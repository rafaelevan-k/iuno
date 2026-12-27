import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { Sql, TransactionSql } from "postgres";

import { migrationsFolder } from "../migrations-folder.js";
import { connectForBackup, END_OF_ROWS, inPieces, type BackupEnd, type BackupHead, type BackupReport } from "./backup.js";
import { BackupError } from "./error.js";
import { unseal } from "./sealed-file.js";
import { copyOf, Digest, linesOf, listTables, nameOf, prepare, readRows, type Table } from "./tables.js";

type Journal = { entries: { when: number; tag: string }[] };

/** Makes the tables as they were at that migration. What came later runs afterwards, on the restored data. */
async function migrateUntil(client: Sql, transaction: TransactionSql, migratedAt: number) {
  const journal = JSON.parse(await readFile(join(migrationsFolder, "meta/_journal.json"), "utf8")) as Journal;
  const entries = journal.entries.filter(({ when }) => when <= migratedAt);
  if (entries.at(-1)?.when !== migratedAt) throw new BackupError("unknown_version");
  const folder = await mkdtemp(join(tmpdir(), "iuno-migrations-"));
  try {
    await mkdir(join(folder, "meta"));
    await writeFile(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
    for (const { tag } of entries) await copyFile(join(migrationsFolder, `${tag}.sql`), join(folder, `${tag}.sql`));
    // All that Drizzle needs of a client. Its own transaction becomes a part of this one.
    const within = { options: client.options, unsafe: transaction.unsafe.bind(transaction), begin: transaction.savepoint.bind(transaction) };
    await migrate(drizzle({ client: within as unknown as Sql }), { migrationsFolder: folder });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/**
 * Takes away what would refuse the rows or change them: references to rows that
 * are not there yet, and triggers that set a time or write into the audit trail.
 * The owner of the tables may do so without being a superuser. Undone by the returned function.
 */
async function openTables(transaction: TransactionSql, tables: readonly Table[]) {
  const references = await transaction<{ table: string; name: string; definition: string }[]>`
    select conrelid::regclass::text as table, quote_ident(conname) as name, pg_get_constraintdef(oid) as definition
    from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace order by 1, 2
  `;
  const forAll = async (statements: string[]) => { await transaction.unsafe(statements.join(";\n")).simple(); };
  await forAll([
    ...references.map(({ table, name }) => `alter table ${table} drop constraint ${name}`),
    ...tables.map((table) => `alter table ${nameOf(table)} disable trigger user`),
    // Some migrations leave rows of their own.
    `truncate ${tables.map(nameOf).join(", ")}`,
  ]);
  return () => forAll([
    ...tables.map((table) => `alter table ${nameOf(table)} enable trigger user`),
    ...references.map(({ table, name, definition }) => `alter table ${table} add constraint ${name} ${definition}`),
  ]);
}

/**
 * Fills a database that has no tables yet, such as the one of a new Supabase
 * project. All of it happens, or nothing: the tables, the rows, and a comparison
 * of every row with the backup.
 */
export async function restoreBackup({ connectionString, key, file }: { connectionString: string; key: Buffer; file: string }): Promise<BackupReport> {
  const lines = linesOf(Readable.from(unseal(file, key)).compose(createGunzip()));
  const next = async <Content>() => {
    const { value, done } = await lines.next();
    if (done) throw new BackupError("not_a_backup");
    return JSON.parse(value.toString()) as Content;
  };
  // Before anything is asked of the database: it is a backup, and nobody changed it.
  const head = await next<BackupHead>();
  const client = connectForBackup(connectionString);
  try {
    const report = await client.begin(async (transaction) => {
      await prepare(transaction);
      if ((await listTables(transaction)).length > 0) throw new BackupError("not_empty");
      await migrateUntil(client, transaction, head.migratedAt);
      const tables = await listTables(transaction);
      const close = await openTables(transaction, tables);

      for (const table of tables) {
        const saved = await next<Table>();
        if (JSON.stringify([saved.name, saved.columns]) !== JSON.stringify([table.name, table.columns])) throw new BackupError("other_tables", table.name);
        async function* rows() {
          for (let row = await lines.next(); !row.done && row.value.toString("latin1") !== END_OF_ROWS; row = await lines.next()) yield row.value;
        }
        await pipeline(Readable.from(inPieces(rows())), await transaction.unsafe(`${copyOf(table)} from stdin`).writable());
      }
      const end = await next<BackupEnd>();
      if (end.contents === undefined) throw new BackupError("other_tables");
      await close();

      for (const table of tables) {
        const digest = new Digest();
        for await (const row of readRows(transaction, table, digest)) void row;
        if (JSON.stringify(digest.content) !== JSON.stringify(end.contents[table.name])) throw new BackupError("not_identical", table.name);
      }
      return { ...head, ...end };
    });
    // Only makes the first questions quicker, and everything is there already.
    await client`analyze`.catch(() => undefined);
    return report as BackupReport;
  } finally {
    await client.end({ timeout: 5 });
    await lines.return(undefined);
  }
}

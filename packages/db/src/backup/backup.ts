import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

import postgres, { type TransactionSql } from "postgres";

import { LONGEST_SILENCE_MS, openSocket } from "../client.js";
import { checkDatabaseUrl } from "../env.js";
import { BackupError } from "./error.js";
import { seal } from "./sealed-file.js";
import { Digest, listTables, prepare, readRows, type TableContent } from "./tables.js";

/**
 * What a backup holds, one line each: first when it was taken and at which
 * migration, then every table followed by its rows and `\.`, and at the end
 * what each table should contain. The tables themselves come from the migrations.
 */
export type BackupHead = { takenAt: string; migratedAt: number };
export type BackupEnd = { contents: Record<string, TableContent> };
export type BackupReport = BackupHead & BackupEnd;

export const END_OF_ROWS = "\\.\n";
const line = (value: object) => Buffer.from(`${JSON.stringify(value)}\n`);

/** Small pieces would each travel alone through every step. */
export async function* inPieces(source: AsyncIterable<Buffer>, bytes = 65_536): AsyncGenerator<Buffer> {
  let pieces: Buffer[] = [];
  let size = 0;
  for await (const piece of source) {
    pieces.push(piece);
    size += piece.length;
    if (size < bytes) continue;
    yield Buffer.concat(pieces);
    [pieces, size] = [[], 0];
  }
  if (size > 0) yield Buffer.concat(pieces);
}

/** One connection of the driver itself, because Drizzle has no COPY. */
export const connectForBackup = (connectionString: string) =>
  postgres(checkDatabaseUrl(connectionString, "The database address"), { max: 1, prepare: false, connect_timeout: 15, onnotice: () => undefined, ...{ socket: openSocket(LONGEST_SILENCE_MS) } });

async function readHead(transaction: TransactionSql): Promise<BackupHead> {
  const [migrations] = await transaction<{ exist: boolean }[]>`select to_regclass('drizzle.__drizzle_migrations') is not null as exist`;
  const [last] = migrations?.exist ? await transaction<{ at: string | null; now: Date }[]>`select max(created_at) as at, now() from drizzle.__drizzle_migrations` : [];
  if (last === undefined || last.at === null) throw new BackupError("not_migrated");
  return { takenAt: last.now.toISOString(), migratedAt: Number(last.at) };
}

/**
 * Writes everything that the database of `connectionString` holds at this
 * moment into `file`, encrypted. Others can go on working. The file only gets
 * its name once it is complete.
 */
export async function createBackup({ connectionString, key, file }: { connectionString: string; key: Buffer; file: string }): Promise<BackupReport> {
  const client = connectForBackup(connectionString);
  const unfinished = `${file}.partial`;
  try {
    const report = await client.begin("isolation level repeatable read read only", async (transaction) => {
      await prepare(transaction);
      const head = await readHead(transaction);
      const contents: BackupEnd["contents"] = {};
      async function* write() {
        yield line(head);
        for (const table of await listTables(transaction)) {
          const digest = new Digest();
          yield line(table);
          yield* readRows(transaction, table, digest);
          yield Buffer.from(END_OF_ROWS);
          contents[table.name] = digest.content;
        }
        yield line({ contents } satisfies BackupEnd);
      }
      await pipeline(Readable.from(inPieces(write())), createGzip(), seal(key), createWriteStream(unfinished, { mode: 0o600 }));
      return { ...head, contents };
    });
    await rename(unfinished, file);
    return report as BackupReport;
  } finally {
    await rm(unfinished, { force: true });
    await client.end({ timeout: 5 });
  }
}

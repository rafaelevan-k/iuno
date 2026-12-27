import { createHash } from "node:crypto";

import type { TransactionSql } from "postgres";

export type Table = { name: string; columns: string[] };
export type TableContent = { rows: number; digest: string };

/** So that the same value is always written the same way, whatever the settings of the server are. */
const SETTINGS = `
  set local timezone = 'UTC';
  set local datestyle = 'ISO, YMD';
  set local bytea_output = 'hex';
  set local extra_float_digits = 1;
  set local statement_timeout = 0;
`;
export const prepare = (transaction: TransactionSql) => transaction.unsafe(SETTINGS).simple();

/** Every table with the data of Iuno. Browsers and the API cannot make one, so none of them is left out. */
export const listTables = async (transaction: TransactionSql): Promise<Table[]> => transaction<Table[]>`
  select relname as name, array_agg(attname::text order by attnum) as columns
  from pg_class join pg_attribute on attrelid = pg_class.oid
  where relnamespace = 'public'::regnamespace and relkind = 'r' and attnum > 0 and not attisdropped
  group by relname order by relname
`;

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
export const nameOf = ({ name }: Pick<Table, "name">) => `public.${quote(name)}`;
export const copyOf = (table: Table) => `copy ${nameOf(table)} (${table.columns.map(quote).join(", ")})`;

/** Line by line, each with its end. PostgreSQL writes a line break inside of a value as `\n`, so a row is a line. */
export async function* linesOf(source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  let rest: Buffer[] = [];
  for await (const chunk of source) {
    let start = 0;
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
      const line = chunk.subarray(start, end + 1);
      yield rest.length === 0 ? line : Buffer.concat([...rest, line]);
      rest = [];
      start = end + 1;
    }
    if (start < chunk.length) rest.push(chunk.subarray(start));
  }
  if (rest.length > 0) yield Buffer.concat(rest);
}

/** Adds up the hashes of the rows, so it does not matter in which order the database hands them out. */
export class Digest {
  private rows = 0;
  private sum = 0n;

  add(row: Buffer) {
    this.rows += 1;
    this.sum = BigInt.asUintN(256, this.sum + BigInt(`0x${createHash("sha256").update(row).digest("hex")}`));
  }

  get content(): TableContent {
    return { rows: this.rows, digest: this.sum.toString(16).padStart(64, "0") };
  }
}

export async function* readRows(transaction: TransactionSql, table: Table, digest: Digest): AsyncGenerator<Buffer> {
  const stream = await transaction.unsafe(`${copyOf(table)} to stdout`).readable();
  for await (const row of linesOf(stream)) {
    digest.add(row);
    yield row;
  }
  // The driver pauses its connection when the stream is full, and goes on once more is read. Nobody
  // reads a stream that has ended, so after a full one it would wait forever for the end of the query.
  stream._read(0);
}

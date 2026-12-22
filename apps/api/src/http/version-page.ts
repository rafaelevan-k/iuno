import { PROBLEM_CODES, type CursorPage, type CursorPaginationQuery } from "@iuno/contracts";

import { decodeCursor, encodeCursor } from "./cursor.js";
import { ApiError } from "./errors.js";

/** One page of a history whose items are ordered by a descending version. */
export async function pageByVersion<Row extends { version: number }, Item>(
  { cursor, limit }: CursorPaginationQuery,
  read: (options: { beforeVersion: number | undefined; limit: number }) => Promise<Row[]>,
  map: (rows: Row[]) => Item[] | Promise<Item[]>,
): Promise<CursorPage<Item>> {
  const rows = await read({
    beforeVersion: cursor === undefined ? undefined : readVersion(cursor),
    // One more than asked for tells whether another page follows.
    limit: limit + 1,
  });
  const shown = rows.slice(0, limit);
  const last = rows.length > limit ? shown.at(-1) : undefined;
  return {
    items: await map(shown),
    pageInfo: {
      nextCursor: last === undefined ? null : encodeCursor([String(last.version)]),
      hasNextPage: last !== undefined,
    },
  };
}

function readVersion(cursor: string): number {
  const [version = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || !/^[1-9]\d{0,8}$/.test(version)) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return Number(version);
}

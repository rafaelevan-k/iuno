import { PROBLEM_CODES } from "@iuno/contracts";
import { describe, expect, it } from "vitest";

import { ApiError } from "./errors.js";
import { decodeCursor, encodeCursor } from "./cursor.js";

describe("cursor codec", () => {
  it("round-trips stable sort values", () => {
    const cursor = encodeCursor(["2026-08-03T00:00:00.000Z", "instrument-1"]);

    expect(decodeCursor(cursor)).toEqual([
      "2026-08-03T00:00:00.000Z",
      "instrument-1",
    ]);
  });

  it("rejects malformed and unsupported cursors", () => {
    const unsupported = Buffer.from(
      JSON.stringify({ version: 2, values: ["instrument-1"] }),
      "utf8",
    ).toString("base64url");

    for (const cursor of ["not a cursor", unsupported]) {
      expect(() => decodeCursor(cursor)).toThrowError(ApiError);

      try {
        decodeCursor(cursor);
      } catch (error) {
        expect(error).toMatchObject({ code: PROBLEM_CODES.invalidCursor });
      }
    }
  });
});

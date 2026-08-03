import {
  CursorPayloadSchema,
  CursorTokenSchema,
  PROBLEM_CODES,
} from "@iuno/contracts";

import { ApiError } from "./errors.js";

export function encodeCursor(values: readonly [string, ...string[]]): string {
  const payload = CursorPayloadSchema.parse({
    version: 1,
    values,
  });

  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): string[] {
  if (!CursorTokenSchema.safeParse(cursor).success) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }

  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const payload = CursorPayloadSchema.parse(JSON.parse(decoded));

    return payload.values;
  } catch {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
}

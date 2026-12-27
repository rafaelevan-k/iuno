import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { readBackupKey } from "./backup.js";

describe("the key of the backups", () => {
  it("is read as its bytes, and may be missing", () => {
    const key = randomBytes(32);
    expect(readBackupKey({ BACKUP_ENCRYPTION_KEY: key.toString("base64url") })).toEqual(key);
    expect(readBackupKey({ BACKUP_ENCRYPTION_KEY: "" })).toBeUndefined();
    expect(readBackupKey({})).toBeUndefined();
  });

  it.each(["too-short", `${"a".repeat(42)}!`, "a".repeat(44)])("is refused without being repeated: %s", (value) => {
    expect(() => readBackupKey({ BACKUP_ENCRYPTION_KEY: value })).toThrow(/^BACKUP_ENCRYPTION_KEY must be 32 bytes in base64url$/);
  });
});

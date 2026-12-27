import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deleteOldBackups, placeForBackup } from "./folder.js";

const NOW = new Date("2026-12-27T09:30:05.123Z");

describe("the folder of the backups", () => {
  let folder: string;

  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "iuno-backups-")); });
  afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

  it("is made when it is missing, and names a backup after its moment", async () => {
    const file = await placeForBackup(join(folder, "new"), NOW);
    expect(basename(file)).toBe("iuno-2026-12-27T09-30-05Z.backup");
    expect(readdirSync(folder)).toEqual(["new"]);
  });

  it("loses only backups that are older than 30 days", async () => {
    const [old, kept] = [["iuno-2026-11-27T09-30-04Z.backup", "iuno-2025-01-01T00-00-00Z.backup"], ["iuno-2026-11-27T09-30-06Z.backup", "iuno-2026-12-27T09-30-05Z.backup", "iuno-2025-01-01.backup", "before-release.backup", "foto.jpg"]];
    for (const name of [...old, ...kept]) writeFileSync(join(folder, name), "");
    expect((await deleteOldBackups(folder, NOW)).toSorted()).toEqual(old.toSorted());
    expect(readdirSync(folder).toSorted()).toEqual(kept.toSorted());
  });
});

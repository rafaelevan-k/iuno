import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { IunoDatabase } from "./database";
import { createKey, seal, unseal } from "./sealed";

/** The device as it was left by a version of Iuno from before the drafts. Written out, because it must not follow the code. */
async function leaveVersionOne(name: string) {
  const old = new Dexie(name);
  old.version(1).stores({ owner: "id", snapshots: "query, savedAt" });
  const key = await createKey();
  await old.table("owner").add({ id: "owner", accountId: "account", keyId: "key", key });
  for (const [query, savedAt] of [["summary", 1], ["goals", 2]] as const) {
    await old.table("snapshots").add({ query, savedAt, shape: "shape", ...await seal(key, `snapshots:${query}`, { from: query }) });
  }
  expect(old.verno).toBe(1);
  old.close();
}

it("keeps everything of version 1, and can open it, after moving to the newest version", async () => {
  await leaveVersionOne("from-one");
  const database = new IunoDatabase("from-one");
  const owner = (await database.owner.get("owner"))!;
  expect(database.verno).toBe(3);
  expect(owner).toMatchObject({ accountId: "account", keyId: "key" });

  const rows = await database.snapshots.orderBy("savedAt").toArray();
  expect(rows.map(({ query, savedAt, shape }) => [query, savedAt, shape])).toEqual([["summary", 1, "shape"], ["goals", 2, "shape"]]);
  expect(await Promise.all(rows.map((row) => unseal(owner.key, `snapshots:${row.query}`, row)))).toEqual([{ from: "summary" }, { from: "goals" }]);

  await database.drafts.add({ entry: "new", ...await seal(owner.key, "drafts:new", "text") });
  expect(await database.drafts.count()).toBe(1);
  expect(await database.operations.count()).toBe(0);
});

it("keeps the drafts of version 2", async () => {
  const old = new Dexie("from-two");
  old.version(2).stores({ owner: "id", snapshots: "query, savedAt", drafts: "entry" });
  const key = await createKey();
  await old.table("owner").add({ id: "owner", accountId: "account", keyId: "key", key });
  await old.table("drafts").add({ entry: "new", ...await seal(key, "drafts:new", "Belum selesai") });
  old.close();
  const database = new IunoDatabase("from-two");
  const [owner, draft] = [await database.owner.get("owner"), await database.drafts.get("new")];
  expect(await unseal(owner!.key, "drafts:new", draft!)).toBe("Belum selesai");
  expect(await database.operations.count()).toBe(0);
});

it("has the same tables on a new device", async () => {
  await leaveVersionOne("upgraded");
  const [upgraded, fresh] = [new IunoDatabase("upgraded"), new IunoDatabase("fresh")];
  await Promise.all([upgraded.open(), fresh.open()]);
  const layout = (database: Dexie) => database.tables.map(({ name, schema }) => [name, schema.primKey.src, schema.indexes.map(({ src }) => src)]);
  expect(layout(upgraded)).toEqual(layout(fresh));
});

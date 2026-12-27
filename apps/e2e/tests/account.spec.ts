import { readFile } from "node:fs/promises";

import { purgeAccount } from "@iuno/db";
import { accountDeletions, transactions } from "@iuno/db/schema";
import { sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";

import { createAccount, createApiClient } from "../src/account.js";
import { signIn } from "../src/sign-in.js";
import { expect, test } from "../src/test.js";

test("everything can be downloaded in one file", async ({ page, context }) => {
  await createAccount(createApiClient(context.request));
  await page.goto("/settings/privacy");
  await page.getByRole("button", { name: "Buat ekspor" }).click();
  await expect(page.getByText(/^Ekspormu siap/)).toBeVisible({ timeout: 30_000 });
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh ZIP" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.zip$/);

  const files = unzipSync(await readFile(await download.path()));
  const all = Object.entries(files).map(([name, content]) => ({ name, text: strFromU8(content) }));
  expect(all.find(({ name }) => name.endsWith(".json"))?.text).toContain("Rumah pertama");
  expect(all.filter(({ name, text }) => name.endsWith(".csv") && text.includes("Gaji"))).not.toEqual([]);
});

test("an account can be deleted, kept after all, and is gone when its time has come", async ({ page, context, iuno }) => {
  await createAccount(createApiClient(context.request));
  const askForDeletion = async () => {
    await page.goto("/settings/privacy/delete-account");
    await page.getByLabel("Ketik HAPUS AKUN untuk melanjutkan").fill("HAPUS AKUN");
    await page.getByRole("button", { name: "Hapus akunku 7 hari lagi" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Penghapusan akunmu dijadwalkan" })).toBeVisible();
  };

  await askForDeletion();
  await page.getByRole("link", { name: "Masuk untuk membatalkan" }).click();
  await signIn(page);
  await expect(page.getByText(/^Akunmu dihapus pada/)).toBeVisible();
  await page.getByRole("button", { name: "Batalkan penghapusan" }).click();
  await expect(page.getByText(/^Akunmu dihapus pada/)).toBeHidden();
  await page.goto("/portfolio?tab=transactions");
  await expect(page.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 5.000.000");

  await askForDeletion();
  const { db } = iuno.database;
  const week = sql`interval '169 hours'`;
  const [due] = await db.update(accountDeletions).set({ requestedAt: sql`${accountDeletions.requestedAt} - ${week}`, scheduledFor: sql`${accountDeletions.scheduledFor} - ${week}` }).returning();
  // What the job of every hour does, with its rights.
  expect(await purgeAccount(db, due!.id)).toBe(true);
  expect(await db.select().from(transactions)).toEqual([]);
  await page.goto("/portfolio");
  await expect(page.getByRole("heading", { level: 1, name: "Buat akunmu" })).toBeVisible();
});

import { transactions } from "@iuno/db/schema";
import type { BrowserContext, Page } from "@playwright/test";
import { eq, isNull } from "drizzle-orm";

import { createAccount, createApiClient } from "../src/account.js";
import { expect, OWNER, test } from "../src/test.js";

const TRANSACTIONS = "/portfolio?tab=transactions";

/** Uses Iuno once with a connection, as everybody does before they are without one. */
async function openOnce(page: Page) {
  await page.goto(TRANSACTIONS);
  await expect(page.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 5.000.000");
  // It keeps the pages before it starts to answer for the server.
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(({ active }) => active?.state === "activated"));
}

/** The only page is closed and opened again, so nothing is left in its memory. */
async function openAgain(context: BrowserContext, page: Page): Promise<Page> {
  await page.close();
  const next = await context.newPage();
  await next.goto(TRANSACTIONS);
  return next;
}

const note = (page: Page) => page.getByRole("main").getByRole("status").first();

test("a transaction that is recorded without a connection survives closing Iuno and arrives once", async ({ page, context, iuno }) => {
  await createAccount(createApiClient(context.request));
  await openOnce(page);
  await context.setOffline(true);

  await page.getByRole("link", { name: "Catat transaksi" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Kamu tetap bisa menyimpan")).toBeVisible();
  await dialog.getByLabel("Nominal setoran").fill("250000");
  await dialog.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByText("Tersimpan di perangkat ini", { exact: true })).toBeVisible();

  const opened = await openAgain(context, page);
  await expect(note(opened)).toContainText("Iuno belum bisa dihubungi. Ini data per");
  await expect(note(opened)).toContainText("1 perubahan menunggu dikirim");
  await expect(opened.getByRole("region", { name: "Belum terkirim (1)" })).toContainText("Rp 250.000");
  await expect(opened.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 5.000.000");

  await context.setOffline(false);
  await expect(opened.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 250.000");
  await expect(opened.getByRole("region", { name: "Belum terkirim" })).toBeHidden();
  await expect(opened.getByRole("region", { name: "Ringkasan" })).toContainText("Rp 5.250.000");
  // Nothing on the page is still a copy.
  await expect(note(opened)).toBeEmpty();
  expect(await iuno.database.db.select().from(transactions).where(eq(transactions.grossAmount, "250000"))).toHaveLength(1);
});

test("a transaction that was also changed somewhere else waits for a choice", async ({ page, context, playwright, iuno }) => {
  const { deposit } = await createAccount(createApiClient(context.request));
  await openOnce(page);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Rincian Setoran kas" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Koreksi" }).click();
  await dialog.getByLabel("Nominal setoran").fill("5100000");
  await dialog.getByRole("button", { name: "Simpan koreksi" }).click();
  await expect(page.getByText("Tersimpan di perangkat ini", { exact: true })).toBeVisible();

  const otherDevice = await playwright.request.newContext();
  const elsewhere = createApiClient(otherDevice);
  await elsewhere("POST", "/auth/sign-in/email", { email: OWNER.email, password: OWNER.password });
  await elsewhere("PUT", `/v1/portfolio/transactions/${deposit.id}`, { type: "cash_deposit", grossAmount: "5200000", occurredAt: deposit.occurredAt, notes: "Gaji" });
  await otherDevice.dispose();

  await context.setOffline(false);
  await expect(note(page)).toContainText("1 perubahan perlu kamu periksa");
  await expect(page.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 5.200.000");
  await note(page).getByRole("link", { name: "Lihat" }).click();
  await page.getByRole("region", { name: "Perlu kamu pilih (1)" }).getByRole("link", { name: "Pilih versi" }).click();
  await expect(page.getByRole("table", { name: "Dampak versi perangkat" })).toContainText("Rp 5.100.000");
  await page.getByRole("radio", { name: /^Versi perangkat/ }).check();
  await page.getByRole("button", { name: "Pakai versi ini" }).click();
  await expect(page.getByRole("heading", { name: "Semua perubahan sudah terkirim" })).toBeVisible();

  await page.goto(TRANSACTIONS);
  await expect(page.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 5.100.000");
  const versions = await iuno.database.db.select({ amount: transactions.grossAmount }).from(transactions).where(isNull(transactions.voidedAt));
  expect(versions.map(({ amount }) => Number(amount))).toEqual([5_100_000]);
});

import { expect, type Page } from "@playwright/test";

import { jakartaDay } from "./dates.js";

const save = (page: Page) => page.getByRole("button", { name: "Simpan dan lanjutkan" }).click();

export async function giveConsents(page: Page, { ai = true } = {}): Promise<void> {
  for (const name of [/Saya sudah membaca pemberitahuan privasi/, /Saya memahami batasan Iuno/, ...(ai ? [/Saya mengizinkan pemrosesan oleh/] : [])]) await page.getByRole("checkbox", { name }).check();
  await save(page);
}

export async function describeFinances(page: Page): Promise<void> {
  const amounts = { "Pemasukan per bulan": "15000000", "Pengeluaran per bulan": "5000000", "Total utang": "0", "Dana darurat saat ini": "20000000", "Budget investasi per bulan": "2000000" };
  for (const [label, amount] of Object.entries(amounts)) await page.getByLabel(label).fill(amount);
  await save(page);
}

/** Of somebody who can take a loss and knows what a fund is. */
export async function answerRiskQuestions(page: Page): Promise<void> {
  for (let part = 1; part <= 5; part += 1) {
    await expect(page.getByText(`Bagian ${part} dari 5`)).toBeVisible();
    // The last answer to most questions is the one of somebody who can take the most.
    for (const question of await page.getByRole("radiogroup").all()) await question.getByRole("radio").last().check();
    if (await page.getByRole("radiogroup", { name: /suku bunga naik/ }).isVisible()) {
      await page.getByRole("radio", { name: "Turun" }).check();
      await page.getByRole("radio", { name: /Reksa dana berisi saham/ }).check();
    }
    await page.getByRole("button", { name: part === 5 ? "Lihat hasil" : "Berikutnya" }).click();
  }
  await expect(page.getByRole("heading", { name: "Batas risikomu" })).toBeVisible();
  await page.getByRole("button", { name: "Lanjutkan" }).click();
}

export async function addGoal(page: Page, name: string): Promise<void> {
  await page.getByLabel("Nama tujuan").fill(name);
  await page.getByLabel("Target", { exact: true }).fill("300000000");
  await page.getByLabel("Tanggal target").fill(jakartaDay(3_650));
  await page.getByRole("button", { name: "Simpan tujuan" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("button", { name: "Lanjutkan" }).click();
}

/** Needs the page with an import on it. */
export async function importTransactions(page: Page, name: string, lines: readonly string[]): Promise<void> {
  await page.getByLabel("Pilih file CSV").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(lines.join("\r\n")) });
  await page.getByRole("combobox", { name: "Format tanggal" }).click();
  await page.getByRole("option", { name: /^Hari\/bulan\/tahun/ }).click();
  await page.getByRole("button", { name: "Periksa file" }).click();
  await page.getByRole("button", { name: "Simpan ke ledger" }).click();
  await expect(page.getByText(`${lines.length - 1} transaksi disimpan`)).toBeVisible();
}

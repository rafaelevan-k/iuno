import { expect, type Page } from "@playwright/test";

import { jakartaDay, lastTradingDay } from "./dates.js";

/** Fills in the dialog that is open with everything that a bond fund needs before it can be recommended. */
export async function describeFund(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  const facts = {
    "Minimum pembelian": "10000", "Kelipatan unit": "0,0001",
    "Biaya beli (%)": "0", "Biaya beli tetap": "0", "Biaya beli paling sedikit": "0", "Biaya jual (%)": "0", "Biaya jual tetap": "0", "Biaya jual paling sedikit": "0", "Biaya pengelolaan per tahun (%)": "1",
    "Jangka waktu minimum (bulan)": "12", "Uang diterima setelah (hari kerja)": "3", "Kategori": "Obligasi", "Tolok ukur": "Indeks obligasi", "Sumber": "Prospektus", "Diperiksa tanggal": jakartaDay(),
  };
  for (const [label, value] of Object.entries(facts)) await dialog.getByRole("textbox", { name: `${label} (opsional)`, exact: true }).fill(value);
  for (const [label, option] of [["Tingkat risiko", "3 dari 7"], ["Bisa dijual", "Setiap hari bursa"]] as const) {
    await dialog.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: option }).click();
  }
  await dialog.getByRole("button", { name: "Simpan instrumen" }).click();
  await expect(dialog).toBeHidden();
}

/** Needs the page of the fund. */
export async function recordNav(page: Page, unitPrice: string): Promise<void> {
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Catat NAB" }).click();
  await dialog.getByLabel("NAB per unit").fill(unitPrice);
  await dialog.getByLabel("Tanggal harga").fill(lastTradingDay());
  await dialog.getByLabel("Sumber").fill("Situs manajer investasi");
  await dialog.getByRole("button", { name: "Simpan harga" }).click();
  await expect(dialog).toBeHidden();
}

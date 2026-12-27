import type { Page } from "@playwright/test";

/** Fills in the form that is open, and opens the result once it is there. */
export async function askForRecommendation(page: Page) {
  await page.getByRole("textbox", { name: "Nominal", exact: true }).fill("1000000");
  await page.getByRole("textbox", { name: "Kas bebas", exact: true }).fill("5000000");
  await page.getByRole("button", { name: "Minta rekomendasi" }).click();
  await page.getByRole("link", { name: "Lihat penjelasan lengkap" }).click();
}

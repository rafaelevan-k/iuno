import { expect, type Page } from "@playwright/test";

import { OWNER } from "./test.js";

export async function signUp(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Nama").fill(OWNER.name);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Buat akun" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Langkah 1 dari 6" })).toBeVisible();
}

/** Fills in the form that is open, which then leads to the page that was asked for. */
export async function signIn(page: Page): Promise<void> {
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

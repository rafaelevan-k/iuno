import { authSessions, transactions } from "@iuno/db/schema";
import type { Page } from "@playwright/test";
import { eq } from "drizzle-orm";

import { createAccount, createApiClient, FUND, recordPrice } from "../src/account.js";
import { askForRecommendation } from "../src/recommendation.js";
import { signIn } from "../src/sign-in.js";
import { expect, test } from "../src/test.js";

const QUESTION = "Berapa nilai portofolioku?";

async function askAssistant(page: Page) {
  await page.getByLabel("Pertanyaanmu").fill(QUESTION);
  await page.getByRole("button", { name: "Tanyakan", exact: true }).click();
}

test("without the model Iuno explains its recommendation itself, and a question can be asked again", async ({ page, context, iuno }) => {
  const api = createApiClient(context.request);
  const { fund } = await createAccount(api);
  await recordPrice(api, fund, "1560");
  iuno.tell({ modelFailsWith: "unavailable" });

  await page.goto("/recommendations/new");
  await askForRecommendation(page);
  await expect(page.getByRole("heading", { level: 1, name: `Pertimbangkan membeli ${FUND}` })).toBeVisible();
  await expect(page.getByText("Penjelasannya memakai kalimat baku Iuno, karena layanan AI sedang terganggu.")).toBeVisible();

  await page.goto("/assistant");
  await askAssistant(page);
  const questions = page.getByRole("article", { name: QUESTION });
  await expect(questions).toContainText("Pertanyaan ini belum terjawab, karena layanan AI sedang terganggu.");
  iuno.tell({ modelFailsWith: null });
  await questions.getByRole("button", { name: "Tanyakan lagi" }).click();
  await expect(questions.last().getByRole("status")).toContainText("Dijawab");
});

test("an old price is called old, and nothing is bought with it", async ({ page, context }) => {
  const api = createApiClient(context.request);
  const { fund } = await createAccount(api);
  await recordPrice(api, fund, "1560", 60);

  await page.goto(`/explore/${fund.id}`);
  await expect(page.getByRole("region", { name: "NAB", exact: true })).toContainText("Kedaluwarsa");
  await page.getByRole("link", { name: "Minta rekomendasi" }).click();
  await askForRecommendation(page);
  await expect(page.getByText("Data belum cukup", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Alasan" })).toContainText(`Belum bisa dinilai karena datanya kurang: ${FUND}.`);
  await expect(page.getByRole("region", { name: "Rencana uangmu" })).toContainText("Dipakai membeliRp 0");
});

test("a budget that is used up stops the model, but not the recommendations", async ({ page, context }) => {
  const api = createApiClient(context.request);
  const { fund } = await createAccount(api);
  await recordPrice(api, fund, "1560");

  await page.goto("/settings/ai");
  await page.getByLabel("Paling banyak").fill("1000");
  await page.getByRole("button", { name: "Simpan budget" }).click();
  // Leaving before the answer would stop the request.
  await expect(page.getByText("Budget AI tersimpan")).toBeVisible();

  await page.goto("/assistant");
  await expect(page.getByRole("region", { name: "Budget AI bulan ini habis" })).toContainText("Sisanya Rp 1.000 dari Rp 1.000");
  await page.getByLabel("Pertanyaanmu").fill(QUESTION);
  await expect(page.getByRole("button", { name: "Tanyakan", exact: true })).toBeDisabled();

  await page.goto("/recommendations/new");
  await askForRecommendation(page);
  await expect(page.getByRole("heading", { level: 1, name: `Pertimbangkan membeli ${FUND}` })).toBeVisible();
  await expect(page.getByText("karena sisa budget AI bulan ini tidak cukup")).toBeVisible();
});

test("a session that ends while something is saved loses nothing", async ({ page, context, iuno }) => {
  await createAccount(createApiClient(context.request));
  await page.goto("/portfolio?tab=transactions");
  await expect(page.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 5.000.000");
  await iuno.database.db.delete(authSessions);

  await page.getByRole("link", { name: "Catat transaksi" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nominal setoran").fill("250000");
  await dialog.getByRole("button", { name: "Simpan transaksi" }).click();
  await expect(page.getByText("Sesimu sudah berakhir. Masuk lagi untuk melanjutkan. 1 perubahan yang belum terkirim masih aman di perangkat ini")).toBeVisible();

  await signIn(page);
  await expect(page).toHaveURL(/\/portfolio\?tab=transactions$/);
  await expect(page.getByRole("table", { name: "Riwayat transaksi" })).toContainText("Rp 250.000");
  expect(await iuno.database.db.select().from(transactions).where(eq(transactions.grossAmount, "250000"))).toHaveLength(1);
});

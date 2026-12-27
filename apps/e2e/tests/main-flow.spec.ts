import { transactions } from "@iuno/db/schema";
import { asc } from "drizzle-orm";

import { jakartaDay, written } from "../src/dates.js";
import { describeFund, recordNav } from "../src/instrument.js";
import { addGoal, answerRiskQuestions, describeFinances, giveConsents, importTransactions } from "../src/onboarding.js";
import { askForRecommendation } from "../src/recommendation.js";
import { signUp } from "../src/sign-in.js";
import { expect, test } from "../src/test.js";

const FUND = "Reksa Dana Contoh";

test("from a new account to a reviewed decision", async ({ page, iuno }) => {
  test.slow();
  const dialog = page.getByRole("dialog");

  await test.step("sign up and answer the questions of onboarding", async () => {
    await signUp(page);
    await giveConsents(page);
    await describeFinances(page);
    await answerRiskQuestions(page);
    await addGoal(page, "Rumah pertama");
  });

  await test.step("import what was bought before", async () => {
    await importTransactions(page, "riwayat.csv", [
      "Tanggal;Jenis;Nama instrumen;Kelas aset;Penerbit/manajer;Unit;Harga per unit;Nominal",
      `${written(jakartaDay(-40))};Setoran;;;;;;5.000.000`,
      `${written(jakartaDay(-38))};Beli;${FUND};Reksa dana obligasi;Manajer Contoh;1.000;1.500;1.500.000`,
    ]);
    await page.getByRole("button", { name: "Lanjutkan" }).click();
    await page.getByRole("button", { name: "Selesai dan buka Dashboard" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Rani/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Rumah pertama" })).toBeVisible();
  });

  await test.step("say what the fund is and record its price", async () => {
    await page.goto("/explore");
    await page.getByRole("link", { name: FUND }).click();
    await page.getByRole("button", { name: "Lengkapi data" }).click();
    await describeFund(page);
    await recordNav(page, "1560");
    await expect(page.getByRole("region", { name: "NAB", exact: true })).toContainText("Rp 1.560");
  });

  await test.step("ask for a recommendation", async () => {
    await page.getByRole("link", { name: "Minta rekomendasi" }).click();
    await askForRecommendation(page);
    await expect(page.getByText("Pertimbangkan membeli", { exact: true })).toBeVisible();
    await expect(page.getByText("Kalimatnya ditulis AI dari OpenAI")).toBeVisible();
    await expect(page.getByRole("region", { name: "Rencana uangmu" })).toContainText(FUND);
  });

  await test.step("accept it and record the purchase", async () => {
    await page.getByRole("radio", { name: /^Terima/ }).check();
    await page.getByLabel("Nominal yang kamu beli").fill("702000");
    await page.getByRole("checkbox", { name: /^Saya membeli sendiri/ }).check();
    await page.getByRole("button", { name: "Simpan keputusan" }).click();
    await page.getByRole("button", { name: `Catat pembelian ${FUND}` }).click();
    await dialog.getByLabel("Jumlah unit").fill("450");
    await dialog.getByLabel("NAB per unit").fill("1560");
    await dialog.getByRole("button", { name: "Simpan transaksi" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("list", { name: "Transaksi yang mengikuti rekomendasi ini" })).toContainText("Rp 702.000");
  });

  await test.step("write down why, and look at the decision again", async () => {
    await page.goto("/behavior?tab=journal");
    await page.getByRole("button", { name: "Tulis jurnal" }).click();
    await dialog.getByLabel("Tesis").fill("Dana ini cocok untuk rumah sepuluh tahun lagi.");
    await dialog.getByLabel("Tinjau lagi pada").fill(jakartaDay(1));
    await dialog.getByRole("combobox", { name: "Rekomendasi" }).click();
    await page.getByRole("option").nth(1).click();
    await dialog.getByRole("button", { name: "Simpan ke jurnal" }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("tab", { name: "Tinjauan" }).click();
    await page.getByRole("list", { name: "Tinjauan yang belum diisi" }).getByRole("link", { name: "Entri jurnal" }).click();
    await expect(page.getByRole("list", { name: "Pemeriksaan proses" }).getByRole("listitem").filter({ hasText: "Sesuai batas risiko" })).toContainText("Terpenuhi");
    await page.getByRole("radio", { name: /^Masih berlaku/ }).check();
    await page.getByRole("radio", { name: "Sudah", exact: true }).check();
    await page.getByLabel("Pelajaran").fill("Tetap ikuti rencana.");
    await page.getByRole("button", { name: "Simpan tinjauan" }).click();
    await expect(page.getByText("Tetap ikuti rencana.")).toBeVisible();
  });

  await test.step("find all of it after the page is opened again", async () => {
    await page.goto("/portfolio?tab=transactions");
    await expect(page.getByText("Rp 702.000").first()).toBeVisible();
    await page.goto("/recommendations");
    await page.getByRole("list", { name: "Riwayat rekomendasi" }).getByRole("link").click();
    await expect(page.getByRole("region", { name: "Keputusanmu" })).toContainText("Diterima");
  });

  const stored = await iuno.database.db.select({ type: transactions.type, quantity: transactions.quantity, amount: transactions.grossAmount }).from(transactions).orderBy(asc(transactions.occurredAt));
  expect(stored.map(({ type, quantity, amount }) => [type, Number(quantity), Number(amount)])).toEqual([["cash_deposit", 0, 5_000_000], ["subscription", 1_000, 1_500_000], ["subscription", 450, 702_000]]);
});

test("from nothing at all to a first decision, without the help of AI", async ({ page }) => {
  test.slow();
  const dialog = page.getByRole("dialog");

  await test.step("skip what is optional", async () => {
    await signUp(page);
    await giveConsents(page, { ai: false });
    await describeFinances(page);
    await answerRiskQuestions(page);
    await addGoal(page, "Rumah pertama");
    await page.getByRole("button", { name: "Lewati langkah ini" }).click();
    await page.getByRole("button", { name: "Selesai dan buka Dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Portofoliomu masih kosong" })).toBeVisible();
  });

  await test.step("hear what is missing before filling in a form", async () => {
    await page.getByRole("link", { name: "Minta yang pertama" }).click();
    await expect(page.getByText("Katalogmu masih kosong, jadi belum ada yang bisa dinilai.")).toBeVisible();
    await page.getByRole("link", { name: "Buka katalog" }).click();
  });

  await test.step("add a fund with its price", async () => {
    await page.getByRole("button", { name: "Tambah instrumen pertama" }).click();
    await dialog.getByRole("combobox", { name: "Kelas aset" }).click();
    await page.getByRole("option", { name: "Reksa dana obligasi" }).click();
    await dialog.getByLabel("Nama", { exact: true }).fill(FUND);
    await dialog.getByLabel("Manajer investasi").fill("Manajer Contoh");
    await describeFund(page);
    await page.getByRole("link", { name: FUND }).click();
    await recordNav(page, "1560");
  });

  await test.step("ask, and put the decision off", async () => {
    await page.getByRole("link", { name: "Minta rekomendasi" }).click();
    await expect(page.getByRole("textbox", { name: "Kas bebas", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Buka katalog" })).toBeHidden();
    await askForRecommendation(page);
    await expect(page.getByRole("heading", { level: 1, name: `Pertimbangkan membeli ${FUND}` })).toBeVisible();
    await expect(page.getByRole("region", { name: "Kandidat yang diperiksa" })).toContainText("Pembelian terkecil Rp 10.000, kelipatan 0,0001 unit. Harga Rp 1.560 per");
    await page.getByRole("radio", { name: /^Tunda/ }).check();
    await page.getByRole("textbox", { name: "Alasan" }).fill("Menunggu gajian.");
    await page.getByLabel("Lihat lagi pada").fill(jakartaDay(7));
    await page.getByRole("button", { name: "Simpan keputusan" }).click();
    await expect(page.getByRole("region", { name: "Keputusanmu" })).toContainText("Ditunda");
  });
});

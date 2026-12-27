import { screen, within } from "@testing-library/react";
import type { HttpHandler } from "msw";
import { expect, it } from "vitest";
import { authHandlers, OWNER } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline, moneyMarketFund } from "@/test/fixtures";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { DELETION, privacyHandlers } from "@/test/privacy-handlers";
import { pushHandlers } from "@/test/push";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { refuse, settingsHandlers } from "@/test/settings-handlers";
import { Settings } from "./settings";

type Profile = Parameters<typeof onboardingHandlers>[0];

function start(profile: Profile = { profile: COMPLETE_PROFILE }, rest: Parameters<typeof settingsHandlers>[0] = {}, exceptions: HttpHandler[] = []) {
  // The first handler that fits is used, so what is special about a test comes first.
  server.use(...exceptions, ...onboardingHandlers(profile).handlers, ...settingsHandlers(rest).handlers, ...authHandlers({ signedIn: true }).handlers, ...pushHandlers().handlers);
  return renderPage(<Settings />);
}
const row = (name: string) => within(screen.getByRole("link", { name }).closest("li")!);

it("shows how everything stands now, and leads to where it is changed", async () => {
  const { container } = start({ profile: COMPLETE_PROFILE, baseline: { ...baseline, investableBudget: "750000", emergencyFundCurrent: "4000000", emergencyFundTarget: "9000000" } });
  expect(await row("Kondisi keuangan").findByText(/^Budget investasi/)).toHaveTextContent(/Rp\s750\.000 per bulan, dana darurat Rp\s4\.000\.000 dari Rp\s9\.000\.000/);
  expect(await row("Profil risiko").findByText(/^Batas risiko \d+ dari 100, dinilai 22 Des 2026$/)).toBeVisible();
  expect(await row("Batas investasi").findByText(/^Belum ada larangan, cadangan kas/)).toHaveTextContent(/Rp\s0$/);
  expect(await row("AI").findByText(/^Contoh 1, terpakai/)).toHaveTextContent(/Rp\s15\.000 dari Rp\s75\.000 bulan ini/);
  expect(await row("Sumber data").findByText("Belum ada instrumen di katalog")).toBeVisible();
  expect(await row("Keamanan").findByText("Verifikasi dua langkah mati")).toBeVisible();
  expect(await row("Notifikasi").findByText(/^Semua jenis masih mati/)).toBeVisible();
  expect(await screen.findByText(`Masuk sebagai ${OWNER.name}, ${OWNER.email}`)).toBeVisible();
  expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Kondisi keuangan", "/settings/finances"],
    ["Profil risiko", "/settings/risk-profile"],
    ["Batas investasi", "/settings/limits"],
    ["AI", "/settings/ai"],
    ["Pola di keputusanmu", "/behavior?tab=patterns"],
    ["Sumber data", "/settings/data-sources"],
    ["Keamanan", "/settings/security"],
    ["Notifikasi", "/settings/notifications"],
    ["Privasi dan data", "/settings/privacy"],
  ]);
  await expectNoAxeViolations(container);
});

it("says what is still missing", async () => {
  start({}, { settings: makeSettings({ aiEnabled: false }) });
  expect(await row("Kondisi keuangan").findByText("Belum diisi. Rekomendasi membutuhkannya.")).toBeVisible();
  expect(await row("Profil risiko").findByText("Belum dinilai. Rekomendasi membutuhkannya.")).toBeVisible();
  expect(await row("AI").findByText("Dimatikan. Tidak ada data yang dikirim.")).toBeVisible();
});

it("says when the risk profile needs another look", async () => {
  start({ assessment: assess(answerAll(1), { reassessmentReasons: ["OLDER_THAN_12_MONTHS"] }) });
  expect(await row("Profil risiko").findByText("Penilaian ini sudah lebih dari 12 bulan. Sebaiknya nilai ulang.")).toBeVisible();
});

it("says when the account is about to go", async () => {
  start(undefined, {}, privacyHandlers({ deletion: DELETION }).handlers);
  expect(await row("Privasi dan data").findByText(/^Akunmu dihapus pada/)).toHaveTextContent("Akunmu dihapus pada 3 Jan 2027, 10.00 WIB");
});

it("points at what needs a look", async () => {
  start(undefined, {
    consents: [],
    settings: makeSettings({ excludedInstrumentIds: [moneyMarketFund.id], excludedIssuers: ["PT Contoh"], cashBuffer: "250000" }),
    sources: { providers: [], prices: { trackedCount: 4, outdated: [{ instrumentId: moneyMarketFund.id, name: moneyMarketFund.name, status: "stale", latestDate: "2026-11-01" }], held: [] } },
  });
  expect(await row("Batas investasi").findByText(/^2 larangan, cadangan kas/)).toHaveTextContent(/Rp\s250\.000$/);
  expect(await row("AI").findByText("Belum bisa dipakai, karena kamu belum mengizinkan pemrosesan oleh AI.")).toBeVisible();
  expect(await row("Sumber data").findByText("1 harga perlu dilihat")).toBeVisible();
});

it("keeps the way to each setting when its state cannot be loaded", async () => {
  start(undefined, undefined, [refuse("*/v1/profile/financial-baselines/current"), refuse("*/v1/ai/usage")]);
  expect(await row("Kondisi keuangan").findByText("Keadaannya sekarang belum bisa dimuat.")).toBeVisible();
  expect(await row("AI").findByText("Keadaannya sekarang belum bisa dimuat.")).toBeVisible();
});

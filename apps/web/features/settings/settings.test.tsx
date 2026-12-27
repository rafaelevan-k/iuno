import { PROBLEM_CODES } from "@iuno/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, type HttpHandler } from "msw";
import { expect, it } from "vitest";
import { assistantHandlers } from "@/test/assistant-handlers";
import { authHandlers, OWNER } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline } from "@/test/fixtures";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { problem } from "@/test/problems";
import { pushHandlers } from "@/test/push";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { Settings } from "./settings";

type Profile = Parameters<typeof onboardingHandlers>[0];

function start(profile: Profile = { profile: COMPLETE_PROFILE }, assistant: Parameters<typeof assistantHandlers>[0] = {}, exceptions: HttpHandler[] = []) {
  // The first handler that fits is used, so what is special about a test comes first.
  server.use(...exceptions, ...onboardingHandlers(profile).handlers, ...assistantHandlers(assistant).handlers, ...authHandlers({ signedIn: true }).handlers, ...pushHandlers().handlers);
  return { user: userEvent.setup(), ...renderPage(<Settings />) };
}
const row = (name: string) => within(screen.getByRole("link", { name }).closest("li")!);

it("shows how everything stands now, and leads to where it is changed", async () => {
  const { container } = start({ profile: COMPLETE_PROFILE, baseline: { ...baseline, investableBudget: "750000", emergencyFundCurrent: "4000000", emergencyFundTarget: "9000000" } });
  expect(await row("Kondisi keuangan").findByText(/^Budget investasi/)).toHaveTextContent(/Rp\s750\.000 per bulan, dana darurat Rp\s4\.000\.000 dari Rp\s9\.000\.000/);
  expect(await row("Profil risiko").findByText(/^Batas risiko \d+ dari 100, dinilai 22 Des 2026$/)).toBeVisible();
  expect(await row("Iuno Assistant").findByText(/^AI menyala/)).toBeVisible();
  expect(await row("Notifikasi").findByText(/^Semua jenis masih mati/)).toBeVisible();
  expect(await screen.findByText(`Masuk sebagai ${OWNER.name}, ${OWNER.email}`)).toBeVisible();
  expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Kondisi keuangan", "/settings/finances"],
    ["Profil risiko", "/settings/risk-profile"],
    ["Iuno Assistant", "/assistant"],
    ["Pola di keputusanmu", "/behavior?tab=patterns"],
    ["Notifikasi", "/settings/notifications"],
  ]);
  await expectNoAxeViolations(container);
});

it("says what is still missing", async () => {
  start({}, { settings: makeSettings({ aiEnabled: false }) });
  expect(await row("Kondisi keuangan").findByText("Belum diisi. Rekomendasi membutuhkannya.")).toBeVisible();
  expect(await row("Profil risiko").findByText("Belum dinilai. Rekomendasi membutuhkannya.")).toBeVisible();
  expect(await row("Iuno Assistant").findByText(/^AI dimatikan/)).toBeVisible();
});

it("says when the risk profile needs another look", async () => {
  start({ assessment: assess(answerAll(1), { reassessmentReasons: ["OLDER_THAN_12_MONTHS"] }) });
  expect(await row("Profil risiko").findByText("Penilaian ini sudah lebih dari 12 bulan. Sebaiknya nilai ulang.")).toBeVisible();
});

it("shows what AI cost this month", async () => {
  start(undefined, { budget: { limit: "75000", used: "15000" } });
  const costs = within(await screen.findByRole("region", { name: "Biaya AI bulan ini" }));
  expect(costs.getByText(/dari/).parentElement).toHaveTextContent(/^Rp\s15\.000 dari Rp\s75\.000$/);
  expect(costs.getByRole("progressbar", { name: "Biaya AI bulan ini" })).toHaveAttribute("aria-valuenow", "15000");
});

it("keeps the way to each setting when its state cannot be loaded", async () => {
  let isDown = true;
  const fail = (path: string) => http.get(path, ({ request }) => isDown ? problem(request, 400, PROBLEM_CODES.validationError, "Ditolak.") : undefined);
  const { user } = start(undefined, undefined, [fail("*/v1/profile/financial-baselines/current"), fail("*/v1/ai/usage")]);
  expect(await row("Kondisi keuangan").findByText("Keadaannya sekarang belum bisa dimuat.")).toBeVisible();
  isDown = false;
  await user.click(await screen.findByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByRole("progressbar", { name: "Biaya AI bulan ini" })).toBeVisible();
});

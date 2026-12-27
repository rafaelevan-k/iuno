import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline } from "@/test/fixtures";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { FinancesPage, RiskProfilePage, withReturn } from "./profile-page";

const FORM = "/recommendations/new?amount=150000";
const at = () => window.location.pathname + window.location.search;

function start(address: string, profile: Parameters<typeof onboardingHandlers>[0] = {}) {
  window.history.replaceState(null, "", address);
  const { state, handlers } = onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, completed: true, ...profile });
  server.use(...handlers);
  return { state, user: userEvent.setup() };
}

beforeEach(() => { window.history.replaceState(null, "", "/"); });

describe("changing the profile for something else", () => {
  it("leads back after saving the finances", async () => {
    const { state, user } = start(withReturn("/settings/finances", FORM));
    renderPage(<FinancesPage />);
    expect(screen.getByRole("link", { name: "Kembali" })).toHaveAttribute("href", FORM);
    const fund = await screen.findByLabelText(/Dana darurat saat ini|Dana darurat yang/);
    await user.clear(fund);
    await user.type(fund, "4500000");
    await user.click(screen.getByRole("button", { name: "Simpan dan lanjutkan" }));
    await waitFor(() => expect(at()).toBe(FORM));
    expect(state.baselines).toMatchObject([{ emergencyFundCurrent: "4500000" }]);
  });

  it("leads back from the risk profile", async () => {
    const { user } = start(withReturn("/settings/risk-profile", FORM));
    renderPage(<RiskProfilePage />);
    await user.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    expect(at()).toBe(FORM);
  });

  it.each([["/settings/finances", "/settings"], ["/settings/finances?next=https%3A%2F%2Fevil.example", "/dashboard"]])("does not leave the app from %s", (address, back) => {
    start(address);
    renderPage(<FinancesPage />);
    expect(screen.getByRole("link", { name: "Kembali" })).toHaveAttribute("href", back);
  });
});

/** Each change of a version as one line. */
const changesOf = (version: string) => within(within(screen.getByRole("region", { name: "Riwayat" })).getByRole("heading", { name: version }).closest("li")!).getAllByRole("term").map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`.replace(/\s+/g, " "));

describe("the history of the finances", () => {
  const first = { ...baseline, id: "00000000-0000-4000-8000-000000000020", version: 1, investableBudget: "150000", monthlyIncome: "2000000", effectiveFrom: "2026-11-01T03:00:00.000Z", effectiveTo: baseline.effectiveFrom };

  it("compares each version with the one before", async () => {
    start("/settings/finances", { earlierBaselines: [first] });
    const { container } = renderPage(<FinancesPage />);
    const history = within(await screen.findByRole("region", { name: "Riwayat" }));
    expect(await history.findByText("Berlaku sekarang")).toBeVisible();
    expect(history.getByText("1 Nov 2026 sampai 20 Des 2026")).toBeVisible();
    const changes = changesOf("Versi 2");
    expect(changes).toHaveLength(2);
    expect(changes.join("\n")).toMatch(/2\.000\.000.*2\.200\.000[^]*150\.000.*200\.000/);
    // The first one has nothing to be compared with.
    expect(changesOf("Versi 1").length).toBeGreaterThan(2);
    await expectNoAxeViolations(container);
  });

  it("adds a version and shows what it changed", async () => {
    const { state, user } = start("/settings/finances");
    renderPage(<FinancesPage />);
    await user.click(await screen.findByRole("button", { name: "Perbarui" }));
    const fund = await screen.findByLabelText(/^Dana darurat saat ini|^Dana darurat yang/);
    await user.clear(fund);
    await user.type(fund, "4500000");
    await user.click(screen.getByRole("button", { name: "Simpan versi baru" }));
    expect(await screen.findByRole("heading", { name: "Yang berlaku sekarang" })).toHaveFocus();
    expect(state.baselines).toHaveLength(1);
    await waitFor(() => expect(changesOf("Versi 3").join()).toMatch(/1\.000\.000.*4\.500\.000/));
    expect(at()).toBe("/settings/finances");
  });

  it("keeps what was typed when another version was saved meanwhile", async () => {
    const { state, user } = start("/settings/finances");
    renderPage(<FinancesPage />);
    await user.click(await screen.findByRole("button", { name: "Perbarui" }));
    const fund = await screen.findByLabelText(/^Dana darurat saat ini|^Dana darurat yang/);
    await user.clear(fund);
    await user.type(fund, "4500000");
    state.baseline = { ...baseline, version: 5 };
    await user.click(screen.getByRole("button", { name: "Simpan versi baru" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/diubah dari tempat lain/);
    expect(fund).toHaveValue("4.500.000");
    expect(state.baselines).toEqual([]);
  });
});

it("shows how the risk profile changed", async () => {
  const [before, now] = [assess(answerAll(0)), assess(answerAll(1), { id: "00000000-0000-4000-8000-000000000032", version: 2 })];
  const { state } = start("/settings/risk-profile", { assessment: now });
  state.risk.earlier = [{ ...before, effectiveTo: now.effectiveFrom }];
  renderPage(<RiskProfilePage />);
  await screen.findByRole("heading", { name: "Versi 2" });
  expect(changesOf("Versi 2")[0]).toMatch(new RegExp(`^Batas risiko: .*${before.riskLimitScore}.*${now.riskLimitScore} dari 100`));
});

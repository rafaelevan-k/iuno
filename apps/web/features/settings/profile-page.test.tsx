import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { FinancesPage, RiskProfilePage, withReturn } from "./profile-page";

const FORM = "/recommendations/new?amount=150000";
const at = () => window.location.pathname + window.location.search;

function start(address: string) {
  window.history.replaceState(null, "", address);
  const { state, handlers } = onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, completed: true });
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

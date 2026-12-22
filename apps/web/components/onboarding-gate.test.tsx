import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingReminder } from "@/features/onboarding/onboarding-reminder";
import { getOnboarding } from "@/lib/api/onboarding";
import { createQueryClient } from "@/lib/queries/client";
import { onboardingKeys } from "@/lib/queries/onboarding";
import { expectNoAxeViolations } from "@/test/axe";
import { scenarios } from "@/test/handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { OnboardingGate } from "./onboarding-gate";

const settled = (queryClient: ReturnType<typeof renderPage>["queryClient"]) =>
  waitFor(() => expect(queryClient.getQueryCache().getAll().map(({ state }) => state.fetchStatus)).toEqual(["idle"]));

beforeEach(() => window.history.replaceState(null, "", "/portfolio"));

describe("OnboardingGate", () => {
  it("takes a new user to the onboarding", async () => {
    server.use(...onboardingHandlers().handlers);
    renderPage(<OnboardingGate />);
    await waitFor(() => expect(window.location.pathname).toBe("/onboarding"));
  });

  it.each([
    ["left halfway", onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], step: "baseline" }).handlers],
    ["withdrew a consent after starting", onboardingHandlers({ consents: ["disclaimer"], step: "goals" }).handlers],
    ["finished", scenarios.success()],
    ["cannot be checked", scenarios.unavailable()],
  ])("keeps the page open for someone who %s", async (_name, handlers) => {
    server.use(...handlers);
    const { queryClient } = renderPage(<OnboardingGate />);
    await settled(queryClient);
    expect(window.location.pathname).toBe("/portfolio");
  });
});

describe("OnboardingReminder", () => {
  it("shows the progress and what is missing", async () => {
    server.use(...onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], step: "baseline" }).handlers);
    const { container } = renderPage(<OnboardingReminder />);
    expect(await screen.findByRole("region", { name: "Onboarding belum selesai" })).toHaveTextContent("1 dari 6 langkah selesai. Belum ada: financial_baseline.");
    expect(screen.getByRole("link", { name: "Lanjutkan" })).toHaveAttribute("href", "/onboarding");
    await expectNoAxeViolations(container);
  });

  it("asks someone who finished only for what is missing again", async () => {
    server.use(...onboardingHandlers({ consents: ["disclaimer"], outdated: ["privacy_notice"], profile: COMPLETE_PROFILE, step: "confirmation", completed: true }).handlers);
    renderPage(<OnboardingReminder />);
    const reminder = await screen.findByRole("region", { name: "Ada data yang perlu dilengkapi" });
    expect(reminder).toHaveTextContent("Belum ada: privacy_notice.");
    expect(reminder).not.toHaveTextContent("langkah selesai");
  });

  it("matches the server's page when the gate has the answer before the page is hydrated", async () => {
    server.use(...onboardingHandlers().handlers);
    const page = (client = createQueryClient()) => <QueryClientProvider client={client}><OnboardingReminder /></QueryClientProvider>;
    const container = document.createElement("main");
    container.innerHTML = renderToString(page());
    document.body.append(container);

    const client = createQueryClient();
    client.setQueryData(onboardingKeys.progress, await getOnboarding());
    const onRecoverableError = vi.fn();
    render(page(client), { container, hydrate: true, onRecoverableError });
    expect(screen.getByRole("region", { name: "Onboarding belum selesai" })).toBeInTheDocument();
    expect(onRecoverableError).not.toHaveBeenCalled();
  });

  it("is not there after finishing", async () => {
    const { queryClient } = renderPage(<OnboardingReminder />);
    await settled(queryClient);
    expect(screen.queryByRole("region")).toBeNull();
  });
});

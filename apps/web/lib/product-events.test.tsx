import { render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageCount } from "@/components/usage-count";
import Dashboard from "@/features/dashboard/dashboard";
import RecommendationPage from "@/features/recommendations/recommendation-detail";
import { portfolioKeys } from "@/lib/queries/portfolio";
import { goalHandlers } from "@/test/goal-handlers";
import { scenarios } from "@/test/handlers";
import { productEventHandlers } from "@/test/product-event-handlers";
import { makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { reviewHandlers } from "@/test/review-handlers";
import { server } from "@/test/server";
import { pageOpens } from "./page-opening";

describe("counting how Iuno is used", () => {
  let counted: ReturnType<typeof productEventHandlers>["counted"];
  beforeEach(() => {
    const events = productEventHandlers();
    counted = events.counted;
    server.use(...recommendationHandlers({ recommendations: [makeRecommendation()] }).handlers, ...reviewHandlers().handlers, ...goalHandlers().handlers, ...events.handlers);
  });

  afterEach(() => vi.restoreAllMocks());

  it("counts a visit under the same number, however often the menu appears", async () => {
    for (let times = 0; times < 2; times += 1) render(<UsageCount />).unmount();
    await waitFor(() => expect(counted).toHaveLength(2));
    expect(counted[0]).toEqual({ name: "app_started", subjectId: expect.any(String) });
    expect(counted[1]).toEqual(counted[0]);
  });

  it("measures from opening the page until its numbers are there, once per view", async () => {
    pageOpens();
    const { queryClient } = renderPage(<Dashboard />);
    await waitFor(() => expect(counted).toHaveLength(1));
    const [event] = counted;
    expect(event).toEqual({ name: "dashboard_shown", subjectId: expect.any(String), durationMs: expect.any(Number) });
    expect(event!.name === "dashboard_shown" && event!.durationMs).toBeLessThan(5_000);
    await queryClient.refetchQueries({ queryKey: portfolioKeys.all });
    expect(counted).toHaveLength(1);
  });

  it("measures nothing while there are no numbers, or nobody is looking", async () => {
    server.use(...scenarios.unavailable(), ...productEventHandlers().handlers);
    renderPage(<Dashboard />).unmount();
    server.resetHandlers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    server.use(...scenarios.success());
    renderPage(<Dashboard />);
    await screen.findByText("Modal tercatat");
    expect(counted).toEqual([]);
  });

  it("counts which recommendation was opened", async () => {
    renderPage(<RecommendationPage id={RECOMMENDATION_ID} />);
    await waitFor(() => expect(counted).toEqual([{ name: "recommendation_opened", subjectId: RECOMMENDATION_ID }]));
  });

  it("goes on when it cannot count", async () => {
    server.use(http.post("*/v1/product-events", () => HttpResponse.error()));
    renderPage(<RecommendationPage id={RECOMMENDATION_ID} />);
    expect(await screen.findByRole("heading", { level: 1, name: makeRecommendation().summary })).toBeVisible();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<UsageCount />);
    expect(counted).toEqual([]);
  });
});

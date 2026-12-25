import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { OfflineRecommendation } from "./offline-recommendation";

it("shows the recommendation that the address names", async () => {
  server.use(...recommendationHandlers({ recommendations: [makeRecommendation({ summary: "Simpan dulu uang ini." })] }).handlers);
  window.history.replaceState(null, "", `/recommendations/${RECOMMENDATION_ID}`);
  renderPage(<OfflineRecommendation />);
  expect(await screen.findByRole("heading", { level: 1, name: "Simpan dulu uang ini." })).toBeVisible();
});

it("asks for nothing when someone opens it by its own address", async () => {
  window.history.replaceState(null, "", "/recommendations/offline");
  renderPage(<OfflineRecommendation />);
  expect(await screen.findByRole("heading", { level: 1, name: "Rekomendasi tidak ditemukan" })).toBeVisible();
});

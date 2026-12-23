import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeJob, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import RequestStatus from "./request-status";

describe("RequestStatus", () => {
  it("keeps asking until the request is over", async () => {
    const job = makeJob();
    const { state, handlers } = recommendationHandlers({ jobs: [job] });
    server.use(...handlers);
    renderPage(<RequestStatus id={job.id} />);
    expect(await screen.findByText(/menunggu giliran/)).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
    state.jobs = [{ ...job, status: "failed", completedAt: "2026-12-24T03:00:05.000Z" }];
    expect(await screen.findByText(/gagal karena kendala teknis/, {}, { timeout: 5_000 })).toBeVisible();
    expect(screen.getByRole("link", { name: "Buat permintaan baru" })).toHaveAttribute("href", "/recommendations/new");
  });

  it("knows a request that does not exist", async () => {
    server.use(...recommendationHandlers().handlers);
    renderPage(<RequestStatus id={makeJob().id} />);
    expect(await screen.findByRole("heading", { name: "Permintaan tidak ditemukan" })).toBeVisible();
  });
});

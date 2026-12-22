import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authHandlers } from "@/test/auth-handlers";
import { server } from "@/test/server";
import LandingPage from "./landing-page";

describe("landing page", () => {
  beforeEach(() => { vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} }); });

  it("offers a visitor to sign in", async () => {
    server.use(...authHandlers().handlers);
    render(<LandingPage />);
    expect(screen.getByRole("link", { name: "Masuk ke ruang keputusan" })).toHaveAttribute("href", "/login?next=%2Fdashboard");
  });

  it("opens the app for the owner", async () => {
    server.use(...authHandlers({ signedIn: true }).handlers);
    render(<LandingPage />);
    expect(await screen.findByRole("link", { name: "Buka ruang keputusan" })).toHaveAttribute("href", "/dashboard");
  });

  it("still works without the API", async () => {
    server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
    render(<LandingPage />);
    expect(await screen.findByRole("link", { name: "Masuk ke ruang keputusan" })).toBeInTheDocument();
  });
});

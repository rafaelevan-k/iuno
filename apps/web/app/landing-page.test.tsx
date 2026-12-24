import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { server } from "@/test/server";
import LandingPage from "./landing-page";

describe("landing page", () => {
  it("offers a visitor to sign in", async () => {
    server.use(...authHandlers().handlers);
    const { container } = render(<LandingPage />);
    expect(screen.getByRole("link", { name: "Masuk" })).toHaveAttribute("href", "/login?next=%2Fdashboard");
    expect(screen.getByRole("link", { name: "Siapkan Iuno" })).toHaveAttribute("href", "/login?next=%2Fonboarding");
    await expectNoAxeViolations(container);
  });

  it("opens the app for the owner", async () => {
    server.use(...authHandlers({ signedIn: true }).handlers);
    render(<LandingPage />);
    expect(await screen.findByRole("link", { name: "Buka Iuno" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "Buka Ringkasan" })).toHaveAttribute("href", "/dashboard");
  });

  it("still works without the API", async () => {
    server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
    render(<LandingPage />);
    expect(await screen.findByRole("link", { name: "Masuk" })).toBeInTheDocument();
  });
});

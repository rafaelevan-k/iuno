import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { authHandlers } from "@/test/auth-handlers";
import { server } from "@/test/server";
import { SignOutButton } from "./sign-out-button";

vi.mock("@/lib/auth/leave");
beforeEach(() => vi.mocked(leaveFor).mockClear());

it("ends the session before leaving", async () => {
  const { state, handlers } = authHandlers({ signedIn: true });
  server.use(...handlers);
  render(<SignOutButton />);
  await userEvent.click(screen.getByRole("button", { name: "Keluar" }));
  await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login"));
  expect(state.signedIn).toBe(false);
});

it("does not pretend to be signed out when it failed", async () => {
  server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));
  render(<SignOutButton />);
  await userEvent.click(screen.getByRole("button", { name: "Keluar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Belum berhasil keluar");
  expect(leaveFor).not.toHaveBeenCalled();
});

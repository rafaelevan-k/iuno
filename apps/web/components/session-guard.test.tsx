import { waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Portfolio from "@/features/portfolio/portfolio";
import { useSaveChange } from "@/lib/queries/changes";
import { leaveFor } from "@/lib/auth/leave";
import { authHandlers } from "@/test/auth-handlers";
import { deposit } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { SessionGuard } from "./session-guard";

vi.mock("@/lib/auth/leave");
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
const LOGIN = "/login?next=%2Fportfolio%3Fadd%3Dtransaction&expired=1";

beforeEach(() => {
  vi.mocked(leaveFor).mockClear();
  window.history.replaceState(null, "", "/portfolio?add=transaction");
});

describe("a session that ends", () => {
  it("leaves once, even when every request on the page is refused", async () => {
    let refused = 0;
    server.use(...authHandlers().handlers, ...scenarios.unauthenticated());
    server.events.on("response:mocked", ({ response }) => { if (response.status === 401) refused += 1; });
    renderPage(<><SessionGuard /><Portfolio /></>);

    await waitFor(() => expect(refused).toBeGreaterThan(1));
    await settle();
    server.events.removeAllListeners();
    expect(vi.mocked(leaveFor).mock.calls).toEqual([[LOGIN]]);
  });

  it("is noticed on a page without data of its own", async () => {
    server.use(...authHandlers().handlers);
    renderPage(<SessionGuard />);
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith(LOGIN));
  });

  it("is noticed when a change is refused", async () => {
    server.use(...scenarios.unauthenticated());
    function Change() {
      const { mutate } = useSaveChange();
      return <button type="button" onClick={() => mutate({ entity: "transaction", entityId: deposit.id, seen: deposit, data: null })}>Batalkan</button>;
    }
    const { getByRole } = renderPage(<Change />);
    getByRole("button").click();
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith(LOGIN));
  });
});

describe("a session that may still be valid", () => {
  it.each([
    ["is valid", authHandlers({ signedIn: true }).handlers],
    ["cannot be checked", [http.get("*/api/auth/get-session", () => HttpResponse.error())]],
    ["is checked too often", [http.get("*/api/auth/get-session", () => new HttpResponse(null, { status: 429 }))]],
  ])("stays on the page when it %s", async (_name, handlers) => {
    server.use(...handlers);
    renderPage(<SessionGuard />);
    await settle();
    expect(leaveFor).not.toHaveBeenCalled();
  });
});

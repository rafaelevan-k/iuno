import { act, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authHandlers } from "@/test/auth-handlers";
import { Caches } from "@/test/caches";
import { endpointOf, installPushSupport, PUBLIC_KEY } from "@/test/push";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { leaveFor } from "./leave";
import { useSignOut } from "./use-sign-out";

vi.mock("./leave", () => ({ leaveFor: vi.fn() }));

let caches: Caches;
beforeEach(async () => {
  caches = new Caches();
  await caches.open("iuno-shell-one");
  await caches.open("iuno-catalog");
  vi.stubGlobal("caches", caches);
  server.use(...authHandlers({ signedIn: true }).handlers);
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

function open() {
  let signingOut!: ReturnType<typeof useSignOut>;
  function Page() { signingOut = useSignOut(); return signingOut.error; }
  renderPage(<Page />);
  return () => act(() => signingOut.leave());
}

it("leaves no stored page or answer on the device", async () => {
  const signOut = open();
  await signOut();
  await waitFor(() => expect(leaveFor).toHaveBeenCalledWith("/login"));
  expect(await caches.keys()).toEqual([]);
});

it("keeps everything while the user is still signed in", async () => {
  server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));
  const signOut = open();
  await signOut();
  expect(leaveFor).not.toHaveBeenCalled();
  expect(await caches.keys()).toHaveLength(2);
});

it("signs out also when the browser refuses its storage", async () => {
  caches.keys = async () => { throw new Error("refused"); };
  const signOut = open();
  await signOut();
  expect(leaveFor).toHaveBeenCalledWith("/login");
});

describe("notifications on this device", () => {
  const subscribed = { endpoint: endpointOf("mine"), key: PUBLIC_KEY };
  let browser: ReturnType<typeof installPushSupport>;
  beforeEach(() => { browser = installPushSupport({ permission: "granted", subscribed }); vi.stubGlobal("caches", caches); });
  afterEach(() => browser.remove());

  it("end when the user signs out", async () => {
    const signOut = open();
    await signOut();
    expect(leaveFor).toHaveBeenCalledWith("/login");
    expect(browser.subscription).toBeNull();
  });

  it("go on while the user is still signed in", async () => {
    server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));
    const signOut = open();
    await signOut();
    expect(browser.subscription).not.toBeNull();
  });

  it("do not keep the user from signing out", async () => {
    browser.subscription!.unsubscribe.mockRejectedValue(new Error("refused"));
    const signOut = open();
    await signOut();
    expect(leaveFor).toHaveBeenCalledWith("/login");
  });
});

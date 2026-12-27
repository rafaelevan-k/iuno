import { findSecrets, SECRETS, startFakeSentry, type FakeSentry } from "@iuno/telemetry/testing";
import { render, screen } from "@testing-library/react";
import { http, HttpResponse, passthrough } from "msw";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { productEventHandlers } from "@/test/product-event-handlers";
import { server } from "@/test/server";

const query = new URLSearchParams(SECRETS).toString();
/** Quotes what it was about, as errors do. */
const quoting = (code?: string) => Object.assign(new TypeError(`Cannot show ${SECRETS.incomeShown} of ${SECRETS.goal}`, { cause: new Error(JSON.stringify(SECRETS)) }), { ...SECRETS, name: "TypeError", code });

describe("what the web tells about itself", () => {
  let sentry: FakeSentry;
  beforeAll(async () => { sentry = await startFakeSentry(); });
  beforeEach(() => {
    sentry.received.length = 0;
    server.use(http.all("http://127.0.0.1*/*", () => passthrough()));
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(() => sentry.close());

  /** The app as it is built with a DSN, or without one. */
  async function build(dsn = sentry.dsn) {
    vi.resetModules();
    vi.stubEnv("SENTRY_DSN", dsn);
    vi.stubEnv("IUNO_ENVIRONMENT", "test");
    const [client, telemetry, crash] = await Promise.all([import("@/lib/api/client"), import("@/lib/telemetry"), import("@/components/states/page-crash")]);
    return { ...client, ...telemetry, ...crash };
  }

  it("sends one ID with a request, and measures it under the same", async () => {
    const { apiRequest, flushTelemetry } = await build();
    let sent: string | null = null;
    server.use(http.post("*/v1/goals", ({ request }) => { sent = request.headers.get("X-Request-Id"); return HttpResponse.json({ ok: true }); }));
    await apiRequest(`/v1/goals?${query}`, z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify(SECRETS) });
    await flushTelemetry();
    expect(sent).toMatch(/^[0-9a-f-]{36}$/);
    expect(sentry.spans()).toMatchObject([{ name: "POST /v1/goals", trace_id: sent!.replaceAll("-", ""), attributes: { status: { value: 200 } } }]);
    expect(findSecrets(sentry.received.join("\n"))).toEqual([]);
  });

  it("tells nothing that a user would not want to see elsewhere, whatever goes wrong", async () => {
    const { apiRequest, reportError, watchErrors, PageCrash, flushTelemetry } = await build();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.use(
      http.get("*/v1/goals", () => HttpResponse.json(SECRETS)),
      http.get("*/v1/journal", () => HttpResponse.json({ code: SECRETS.token, detail: SECRETS.journal }, { status: 500 })),
      http.get("*/v1/settings", () => HttpResponse.error()),
    );
    for (const path of ["goals", "journal", "settings"]) await expect(apiRequest(`/v1/${path}?${query}`, z.object({ ok: z.boolean() }))).rejects.toThrow();
    watchErrors();
    window.dispatchEvent(new ErrorEvent("error", { error: quoting("TIMEOUT"), message: SECRETS.journal }));
    window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: SECRETS.journal }));
    reportError(quoting());
    render(<PageCrash error={quoting()} retry={() => undefined} advice="Coba lagi." />);
    expect(screen.getByRole("alert")).not.toHaveTextContent(SECRETS.goal);
    await flushTelemetry();
    expect(sentry.spans().map(({ name, status }) => `${String(name)} ${String(status)}`)).toEqual(expect.arrayContaining(["GET /v1/goals ok", "GET /v1/journal error", "GET /v1/settings error"]));
    expect(sentry.errors().length).toBeGreaterThanOrEqual(4);
    expect(sentry.errors()[0]).toMatchObject({ tags: { errorCode: "INVALID_RESPONSE", traceId: expect.any(String) } });
    expect(findSecrets(sentry.received.join("\n"))).toEqual([]);
  });

  it("tells nobody anything without a DSN", async () => {
    const { apiRequest, reportError } = await build("");
    server.use(http.get("*/v1/goals", () => HttpResponse.json({ ok: true })));
    await apiRequest("/v1/goals", z.object({ ok: z.boolean() }));
    reportError(quoting());
    await vi.dynamicImportSettled();
    expect(sentry.received).toEqual([]);
  });

  it("counts a page that gave way to an error, once per visit", async () => {
    const { counted, handlers } = productEventHandlers();
    server.use(...handlers);
    const { PageCrash } = await build("");
    render(<><PageCrash error={quoting()} retry={() => undefined} advice="Coba lagi." /><PageCrash error={quoting()} retry={() => undefined} advice="Coba lagi." /></>);
    await vi.waitFor(() => expect(counted).toHaveLength(4));
    expect(new Set(counted.map(({ name }) => name))).toEqual(new Set(["app_started", "app_crashed"]));
    expect(new Set(counted.map(({ subjectId }) => subjectId)).size).toBe(1);
  });
});

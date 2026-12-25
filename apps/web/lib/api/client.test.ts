import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { isConnected, reportAnswer, reportNoAnswer } from "@/lib/offline/connection";
import { createQueryClient } from "@/lib/queries/client";
import { KEPT_AT } from "@/service-worker/shared";
import { summary } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { server } from "@/test/server";
import { IunoApiError, nextCursor, pagePath, type ApiErrorCode } from "./client";
import { describeApiError } from "./errors";
import { getPortfolioSummary } from "./portfolio";

const failure = (request: Promise<unknown>) => request.then(() => { throw new Error("Expected a failure"); }, (error: unknown) => error as IunoApiError);

describe("apiRequest", () => {
  it.each([
    ["an amount sent as a number", () => HttpResponse.json({ ...summary, totalValue: 512500 }), { code: "INVALID_RESPONSE", status: 200 }],
    ["a page instead of JSON", () => HttpResponse.html("<h1>Proxy</h1>"), { code: "INVALID_RESPONSE", status: 200 }],
    ["an error from the proxy", () => new HttpResponse("Internal Server Error", { status: 500 }), { code: "SERVICE_UNAVAILABLE", status: 500 }],
    ["an error without details", () => HttpResponse.html("<h1>Teapot</h1>", { status: 418 }), { code: "UNKNOWN", status: 418 }],
  ])("rejects %s", async (_name, respond, expected) => {
    server.use(http.get("*/v1/portfolio/summary", respond));
    expect(await failure(getPortfolioSummary())).toMatchObject(expected);
  });

  it("reads how long to wait", async () => {
    server.use(...scenarios.rateLimited());
    expect(await failure(getPortfolioSummary())).toMatchObject({ code: "RATE_LIMIT_EXCEEDED", retryAfter: 60 });
  });
});

describe("whether Iuno can be reached", () => {
  afterEach(reportAnswer);

  it.each([
    ["an answer", () => HttpResponse.json(summary), true],
    ["an answer that says no", () => HttpResponse.json({}, { status: 404 }), true],
    ["an answer that the service worker kept", () => HttpResponse.json(summary, { headers: { [KEPT_AT]: "1" } }), false],
    ["no answer", () => HttpResponse.error(), false],
    ["a proxy without Iuno behind it", () => new HttpResponse("Bad gateway", { status: 502 }), false],
  ])("follows from %s", async (_name, respond, expected) => {
    reportNoAnswer();
    server.use(http.get("*/v1/portfolio/summary", respond));
    await getPortfolioSummary().catch(() => undefined);
    expect(isConnected()).toBe(expected);
  });

  it("is not doubted because of one request", async () => {
    server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.error()));
    await failure(getPortfolioSummary());
    expect(isConnected()).toBe(true);
  });
});

describe("query retries", () => {
  const attempts = async (respond: () => Response) => {
    let count = 0;
    server.use(http.get("*/v1/portfolio/summary", () => { count += 1; return respond() as HttpResponse<null>; }));
    await createQueryClient({ retryDelay: 0 }).fetchQuery({ queryKey: ["test"], queryFn: () => getPortfolioSummary() }).catch(() => {});
    return count;
  };

  it("tries again when the failure can pass", async () => {
    expect(await attempts(() => HttpResponse.error())).toBe(3);
    expect(await attempts(() => new HttpResponse(null, { status: 503 }))).toBe(3);
  });

  it.each([400, 401, 404, 409, 412, 429])("does not repeat a %s", async (status) => {
    expect(await attempts(() => new HttpResponse(null, { status }))).toBe(1);
  });
});

describe("paging", () => {
  it("builds the path and finds the next page", () => {
    expect(pagePath("/v1/items")).toBe("/v1/items?limit=20");
    expect(pagePath("/v1/items", { limit: 50, cursor: "abc_-1" })).toBe("/v1/items?limit=50&cursor=abc_-1");
    expect(() => pagePath("/v1/items", { limit: 101 })).toThrow();
    expect(nextCursor({ pageInfo: { nextCursor: "abc", hasNextPage: true } })).toBe("abc");
    expect(nextCursor({ pageInfo: { nextCursor: null, hasNextPage: false } })).toBeNull();
  });
});

describe("describeApiError", () => {
  const describeCode = (code: ApiErrorCode, details = {}) => describeApiError(new IunoApiError(code, 0, details));

  it("tells conflicts, outdated data, and rate limits apart", () => {
    const codes = ["PORTFOLIO_CONFLICT", "IDEMPOTENCY_IN_PROGRESS", "IDEMPOTENCY_CONFLICT", "PRECONDITION_FAILED", "RATE_LIMIT_EXCEEDED"] as const;
    expect(new Set(codes.map((code) => describeCode(code))).size).toBe(codes.length);
  });

  it.each([[undefined, "beberapa saat lagi"], [0, "1 detik"], [45, "45 detik"], [61, "2 menit"], [900, "15 menit"]])("waits %s seconds", (retryAfter, text) => {
    expect(describeCode("RATE_LIMIT_EXCEEDED", { retryAfter })).toContain(text);
  });

  it("does not show an unknown error's own text", () => {
    expect(describeApiError(new TypeError("x is undefined"))).toBe("Terjadi kendala tak terduga. Coba lagi beberapa saat.");
  });
});

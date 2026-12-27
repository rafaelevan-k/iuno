import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createRedisStub, createUpstashStub } from "../testing/redis-stub.js";
import { WEB_ORIGIN } from "../testing/browser.js";
import { errorHandler } from "./errors.js";
import { createRateLimits, type CreateRateLimitStore } from "./rate-limits.js";
import { createRedisRateLimitStore, createUpstashRateLimitStore } from "./redis-rate-limit-store.js";
import type { UserServices } from "./user-services.js";
import { readProblems } from "../testing/log.js";

const config = readApiConfig({
  NODE_ENV: "test",
  REQUEST_LOGGING: "false",
  RATE_LIMIT_READ_MAX: "4",
  RATE_LIMIT_MUTATION_MAX: "3",
  RATE_LIMIT_AUTH_MAX: "2",
  RATE_LIMIT_AI_MAX: "1",
});

function start(createRateLimitStore?: CreateRateLimitStore) {
  const app = createApp({
    config,
    auth: { handler: async () => new Response("{}") },
    authenticate: async (incoming) => {
      const id = incoming.get("X-Test-User");
      return id === undefined ? undefined : { id, sessionId: "00000000-0000-4000-8000-000000000000", signedInAt: new Date() };
    },
    createUserServices: () => ({ portfolio: { getSummary: async () => ({}) } }) as unknown as UserServices,
    ...(createRateLimitStore && { createRateLimitStore }),
  });
  const send = (method: "get" | "post", path: string, user?: string) => {
    const sent = request(app)[method](path).set("Origin", WEB_ORIGIN);
    return user === undefined ? sent : sent.set("X-Test-User", user);
  };
  return {
    send,
    /** Sends one after another and lists the statuses. */
    statuses: async (count: number, ...args: Parameters<typeof send>) => {
      const result: number[] = [];
      for (let index = 0; index < count; index += 1) result.push((await send(...args)).status);
      return result;
    },
  };
}

const SUMMARY = "/v1/portfolio/summary";
const LEDGER = "/v1/portfolio/transactions";
const SIGN_IN = "/api/auth/sign-in/email";

describe("rate limits", () => {
  it("counts reads, changes, and sign-in attempts separately", async () => {
    const { send, statuses } = start();
    expect(await statuses(5, "get", SUMMARY, "a")).toEqual([200, 200, 200, 200, 429]);
    // 400: the change has no Idempotency-Key, but it still counts.
    expect(await statuses(4, "post", LEDGER, "a")).toEqual([400, 400, 400, 429]);
    expect(await statuses(3, "post", SIGN_IN)).toEqual([200, 200, 429]);

    const refused = await send("get", SUMMARY, "a").expect(429);
    expect(refused.body.code).toBe(PROBLEM_CODES.rateLimitExceeded);
    expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("counts trying out a plan as a read, so saving stays possible", async () => {
    const { statuses } = start();
    // 400: the goal ID is not valid, but it still counts.
    expect(await statuses(5, "post", "/v1/goals/x/projection", "a")).toEqual([400, 400, 400, 400, 429]);
    expect(await statuses(1, "post", LEDGER, "a")).toEqual([400]);
  });

  it("counts per user after sign-in and per address before", async () => {
    const { statuses } = start();
    await statuses(5, "get", SUMMARY, "a");
    expect(await statuses(1, "get", SUMMARY, "b")).toEqual([200]);
    expect(await statuses(5, "get", SUMMARY)).toEqual([401, 401, 401, 401, 429]);
    // The same address, so checking the session shares that count.
    expect(await statuses(1, "get", "/api/auth/get-session")).toEqual([429]);
    expect(await statuses(6, "get", "/v1/health")).toEqual([200, 200, 200, 200, 200, 200]);
  });

  it("is strictest for AI", async () => {
    const app = express();
    app.post("/ai", createRateLimits(config).ai, (_request, response) => { response.json({}); });
    app.use(errorHandler);
    await request(app).post("/ai").expect(200);
    await request(app).post("/ai").expect(429);
    const { ai, auth, mutation, read } = readApiConfig({ NODE_ENV: "test" }).rateLimits;
    expect([ai, auth, mutation, read]).toEqual([ai, auth, mutation, read].sort((a, b) => a - b));
  });
});

describe("rate limits in Redis", () => {
  const closers: (() => unknown)[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(closers.splice(0).map((close) => close()));
  });
  const connect = async (url: string) => {
    const store = await createRedisRateLimitStore(url);
    closers.push(store.close);
    return start(store.createStore);
  };

  it("shares the counts between two API processes", async () => {
    let url = process.env.TEST_REDIS_URL;
    if (url === undefined) {
      const stub = await createRedisStub();
      closers.push(stub.close);
      url = stub.url;
    }
    const [first, second] = [await connect(url), await connect(url)];

    const user = randomUUID();
    expect(await first.statuses(2, "get", SUMMARY, user)).toEqual([200, 200]);
    expect(await second.statuses(3, "get", SUMMARY, user)).toEqual([200, 200, 429]);
    expect(await first.statuses(1, "get", SUMMARY, user)).toEqual([429]);
    expect(await first.statuses(1, "post", LEDGER, user)).toEqual([400]);
  });

  it("shares the counts over the REST API of Upstash", async () => {
    const stub = await createUpstashStub();
    closers.push(stub.close);
    const connected = () => start(createUpstashRateLimitStore({ url: stub.url, token: stub.token }).createStore);
    const [first, second] = [connected(), connected()];
    expect(await first.statuses(3, "get", SUMMARY, "a")).toEqual([200, 200, 200]);
    expect(await second.statuses(2, "get", SUMMARY, "a")).toEqual([200, 429]);

    // A wrong token must not open what has to stay limited.
    const refused = start(createUpstashRateLimitStore({ url: stub.url, token: "wrong" }).createStore);
    await refused.send("post", SIGN_IN).expect(500);
    await refused.send("get", SUMMARY, "a").expect(200);
  });

  it("keeps data readable but refuses sign-in attempts while Redis is down", async () => {
    const stub = await createRedisStub();
    await stub.close();
    const printed = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { send, statuses } = await connect(stub.url);

    expect(await statuses(6, "get", SUMMARY, "a")).toEqual([200, 200, 200, 200, 200, 200]);
    await send("post", SIGN_IN).expect(500);
    expect(readProblems().filter((name) => name === "redis_unreachable")).toHaveLength(1);
    expect(readProblems()).toContain("rate_limit_not_counted");
    expect(printed).not.toHaveBeenCalled();
  });
});

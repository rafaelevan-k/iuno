import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import type { IunoDatabase } from "@iuno/db";
import { createTestDatabase, seedEverythingOfUser, seedInstrument, seedSession, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql, type SQL } from "drizzle-orm";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { createUserServices } from "./http/user-services.js";
import { createJobDefinitions } from "./jobs/definitions.js";
import { Jobs } from "./jobs/jobs.js";
import { signedInAs, WEB_ORIGIN } from "./testing/browser.js";
import { listRoutePatterns } from "./testing/routes.js";

const config = readApiConfig({
  NODE_ENV: "test", REQUEST_LOGGING: "false", LOG_LEVEL: "silent", IUNO_OWNER_EMAIL: "owner@example.com", BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters",
  RATE_LIMIT_READ_MAX: "100000", RATE_LIMIT_MUTATION_MAX: "100000", RATE_LIMIT_AUTH_MAX: "100000", RATE_LIMIT_AI_MAX: "100000",
});
const journalKeys = [{ version: 1, key: randomBytes(32).toString("base64url") }];

type Send = { method: string; path: string; body?: unknown; query?: Record<string, string> };

describe("whoever tries to get more out of the API than is theirs", () => {
  let database: TestDatabase;
  let victim: string;
  let attacker: string;
  let sessionId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    victim = (await seedEverythingOfUser(database.db)).userId;
    attacker = (await seedUser(database.db)).id;
    sessionId = (await seedSession(database.db, attacker)).id;
  }, 60_000);
  afterAll(() => database?.close());

  const appFor = (userId: string, databaseOf: (userId: string) => IunoDatabase = database.forUser) => {
    const jobs = new Jobs({ repository: undefined as never, definitions: createJobDefinitions(database.worker), createDispatcher: () => ({ dispatch: async () => undefined }) });
    return createApp({
      config, auth: createAuth({ config: { ...config, auth: config.auth! }, db: database.api, rateLimit: false }), authenticate: signedInAs(userId, new Date(), sessionId), eventStream: { pollMs: 5 }, checkReadiness: async () => undefined, getSignInOptions: async () => ({ google: false, registration: false }) as never,
      createUserServices: createUserServices(databaseOf, { jobs: Object.assign(jobs, { enqueue: async () => ({ id: randomUUID(), created: true }), startAgain: async () => undefined }), journalKeys, vapid: { publicKey: "B".repeat(87) } }),
    });
  };
  const send = (app: Express, { method, path, body, query = {} }: Send) => {
    const asked = request(app)[method.toLowerCase() as "get"](path).query(query).set("Origin", WEB_ORIGIN).set("Idempotency-Key", randomUUID());
    return body === undefined ? asked : asked.set("Content-Type", "application/json").send(typeof body === "string" ? body : JSON.stringify(body));
  };
  const read = async <Row>(query: SQL) => ((await database.db.execute(query)) as unknown as { rows: Row[] }).rows;
  const patterns = () => listRoutePatterns(appFor(attacker)).map((route) => route.split(" ") as [string, string]).filter(([, path]) => path.startsWith("/v1"));

  describe("with an ID of somebody else", () => {
    /** The tables that each parameter names a row of. What everybody shares is not here. */
    const TABLES: Record<string, string> = {
      transactionId: "transactions", importId: "import_batches", mappingId: "import_mappings", itemId: "watchlist_items", notificationId: "notifications", subscriptionId: "push_subscriptions", goalId: "goals",
      jobId: "recommendation_requests", recommendationId: "recommendations", threadId: "assistant_threads", messageId: "assistant_messages", entryId: "journal_entries", signalId: "behavior_signals",
      reviewId: "outcome_reviews", operationId: "sync_operations", exportId: "data_exports",
    };
    const SHARED = ["instrumentId", "actionId", "indicator"];
    const thesis = "Punya orang lain";
    const deposit = { type: "cash_deposit", grossAmount: "1", occurredAt: "2026-08-02T03:00:00.000Z" };
    /** What gets each change past its validation. */
    const BODIES: Record<string, object> = {
      "PUT /v1/portfolio/transactions/:transactionId": deposit,
      "PUT /v1/watchlist/:itemId": { reason: thesis },
      "PUT /v1/goals/:goalId": { name: thesis, targetAmount: "1", targetDate: "2040-01-01", priority: 1, targetAllocation: { equity: "100" }, status: "active" },
      "POST /v1/goals/:goalId/projection": {},
      "POST /v1/recommendations/:recommendationId/decision": { decision: "reject", reason: thesis },
      "POST /v1/assistant/threads/:threadId/messages": { question: "Bagaimana portofolioku?" },
      "PUT /v1/journal/:entryId": { thesis },
      "PUT /v1/behavior/signals/:signalId/correction": { excludedEvidence: [] },
      "PUT /v1/outcome-reviews/:reviewId/completion": { thesisStatus: "holds", triggersChecked: true },
      "PUT /v1/outcome-reviews/:reviewId/due-date": { dueOn: "2040-01-01" },
      "POST /v1/sync/conflicts/:operationId/preview": { choice: "server", serverVersion: 1 },
      "POST /v1/sync/conflicts/:operationId/resolve": { choice: "server", serverVersion: 1 },
    };
    const everythingStored = async () => {
      const tables = await read<{ name: string }>(sql`select tablename as name from pg_tables where schemaname = 'public' and tablename <> 'idempotency_records' order by 1`);
      return Object.fromEntries(await Promise.all(tables.map(async ({ name }) => [name, (await read<{ row: string }>(sql`select to_jsonb(t)::text as row from ${sql.identifier(name)} as t order by 1`)).map(({ row }) => row)] as const)));
    };

    // The code has to be enough by itself, and the policies of the database are there for when it is not.
    it.each<[string, () => (userId: string) => IunoDatabase]>([
      ["the code alone", () => () => database.db],
      ["the policies of the database as well", () => database.forUser],
    ])("finds nothing and changes nothing, on any route, with %s", async (_case, databaseOf) => {
      const app = appFor(attacker, databaseOf());
      const before = await everythingStored();
      const answers: Record<string, number> = {};
      for (const [method, pattern] of patterns()) {
        const names = [...pattern.matchAll(/:(\w+)/g)].map(([, name]) => name ?? "");
        if (names.length === 0 || names.every((name) => SHARED.includes(name))) continue;
        let path = pattern;
        for (const name of names) {
          const table = pattern.startsWith("/v1/system-health/jobs") ? "jobs" : TABLES[name];
          if (table === undefined) throw new Error(`Say in TABLES what :${name} of ${pattern} is, or in SHARED that it belongs to everybody`);
          const [row] = await read<{ id: string }>(table === "sync_operations" ? sql`select client_operation_id as id from sync_operations where user_id = ${victim}` : sql`select id from ${sql.identifier(table)} where user_id = ${victim}`);
          path = path.replace(`:${name}`, row?.id ?? "");
        }
        const { status, text } = await send(app, { method, path, ...(method !== "GET" && { body: BODIES[`${method} ${pattern}`] ?? {} }) });
        answers[`${method} ${pattern}`] = status;
        expect(text, pattern).not.toContain(victim);
      }
      // Taking away what is not there is done already, so that alone says nothing about it.
      const idempotent = Object.entries(answers).filter(([, status]) => status === 204).map(([route]) => route);
      expect(idempotent.every((route) => route.startsWith("DELETE "))).toBe(true);
      expect(Object.entries(answers).filter(([route, status]) => status !== 404 && !idempotent.includes(route))).toEqual([]);
      expect(Object.keys(answers).length).toBeGreaterThan(35);
      expect(await everythingStored()).toEqual(before);
    });

    it("cannot be referred to either", async () => {
      const idOf = async (table: string) => (await read<{ id: string }>(sql`select id from ${sql.identifier(table)} where user_id = ${victim}`))[0]?.id;
      const [goalId, recommendationId, transactionId, importId] = [await idOf("goals"), await idOf("recommendations"), await idOf("transactions"), await idOf("import_batches")];
      for (const databaseOf of [() => database.db, database.forUser]) {
        const app = appFor(attacker, databaseOf);
        for (const [path, body] of [
          ["/v1/portfolio/transactions", { ...deposit, goalId }],
          ["/v1/portfolio/transactions", { ...deposit, recommendationId }],
          ["/v1/journal", { thesis, transactionId }],
          ["/v1/journal", { thesis, recommendationId }],
          ["/v1/imports/transactions/commit", { importId }],
          ["/v1/recommendation-requests", { amount: "100000", confirmedFreeCash: "100000", goalId }],
        ] as const) {
          const { status, text } = await send(app, { method: "POST", path, body });
          expect([400, 404, 409], `${path} ${JSON.stringify(body)}: ${text}`).toContain(status);
        }
      }
      expect(await read(sql`select from transactions where user_id = ${attacker} union all select from journal_entries where user_id = ${attacker} union all select from recommendation_requests where user_id = ${attacker}`)).toEqual([]);
    });
  });

  describe("with input that is made to break something", () => {
    const HOSTILE = ["' OR 1=1 --", "'; drop table goals; --", "%' or true --", "\\", "\u0000", "\ud800", "${7*7}{{7*7}}", "<script>alert(1)</script>", "../../../etc/passwd", "=cmd|' /C calc'!A0", "9".repeat(400), "1e999", "-0", "NaN", "[object Object]", "__proto__"];
    const IN_A_QUERY = new Set(["' OR 1=1 --", "\u0000", "9".repeat(400), "1e999"]);
    /** Words of PostgreSQL, Drizzle, and Node.js that only an error of theirs has. */
    const INTERNAL = /Failed query|syntax error|relation "|violates|pg_|drizzle|node_modules|\bat .+:\d+:\d+|ECONN|invalid (?:input syntax|byte sequence)|TypeError|postgres/i;

    it("answers each time that the input is wrong, without telling how it works inside", async () => {
      const app = appFor(attacker);
      const problems: string[] = [];
      const visit = async (asked: Send) => {
        const answer = await send(app, asked).timeout(2_000).catch((error: { response?: { status: number; text: string } }) => error.response);
        if (answer !== undefined && (answer.status >= 500 || INTERNAL.test(answer.text ?? ""))) problems.push(`${asked.method} ${asked.path} ${JSON.stringify(asked.query ?? asked.body).slice(0, 80)}: ${answer.status} ${(answer.text ?? "").slice(0, 120)}`);
      };
      for (const [method, pattern] of patterns()) {
        const filled = pattern.replace(/:\w+/g, randomUUID());
        for (const text of HOSTILE) {
          if (pattern.includes(":")) await visit({ method, path: pattern.replace(/:\w+/g, encodeURIComponent(text.replace("\ud800", "\ufffd"))), ...(method !== "GET" && { body: {} }) });
          // One at a time, because the rest would not be looked at.
          if (method === "GET" && IN_A_QUERY.has(text)) for (const name of ["search", "issuer", "cursor", "status", "limit", "from", "ids", "instrumentId", "sort"]) await visit({ method, path: filled, query: { [name]: text } });
        }
        if (method !== "GET") for (const body of ["", "[]", "null", "\"text\"", "{", `{"a":${"[".repeat(20_000)}${"]".repeat(20_000)}}`, "{\"__proto__\":{\"isAdmin\":true}}"]) await visit({ method, path: filled, body });
      }
      expect(problems).toEqual([]);
    }, 120_000);

    it("takes any text as text, wherever a text is allowed", async () => {
      const app = appFor(attacker);
      const instrumentId = (await seedInstrument(database.db)).id;
      const outcomes = new Set<number>();
      for (const text of HOSTILE) {
        for (const [method, path, body] of [
          ["POST", "/v1/goals", { name: `a${text}`.slice(0, 80), targetAmount: "1", targetDate: "2040-01-01", priority: 1, targetAllocation: { equity: "100" } }],
          ["POST", "/v1/watchlist", { instrumentId, reason: `a${text}`, note: text }],
          ["POST", "/v1/journal", { thesis: `abc${text}`, expectation: text }],
          ["POST", "/v1/portfolio/transactions", { type: "cash_deposit", grossAmount: "1", occurredAt: "2026-08-02T03:00:00.000Z", notes: text }],
          ["POST", "/v1/portfolio/transactions", { type: "cash_deposit", grossAmount: text, occurredAt: text }],
          ["POST", "/v1/instruments", { name: `a${text}`.slice(0, 100), symbol: text.slice(0, 20), issuerOrManager: text, assetClass: "equity" }],
          ["POST", "/v1/imports/mappings", { source: text, format: { numberFormat: "id", dateFormat: "YYYY-MM-DD", columns: { date: text } } }],
        ] as const) {
          const answer = await send(app, { method, path, body });
          outcomes.add(answer.status);
          expect([200, 201, 400, 409], `${path} ${JSON.stringify(text)}: ${answer.text}`).toContain(answer.status);
          expect(answer.text).not.toMatch(INTERNAL);
        }
        const found = await send(app, { method: "GET", path: "/v1/instruments", query: { search: `nothing is called ${text.replace("\ud800", "").replace("\u0000", "")}`.slice(0, 60) } });
        expect(found.body.items, text).toEqual([]);
      }
      expect(outcomes).toContain(201);
      const names = (await send(app, { method: "GET", path: "/v1/goals", query: { limit: "50" } }).expect(200)).body.items.map(({ name }: { name: string }) => name) as string[];
      expect(names).toContain("a'; drop table goals; --");
    });

    it.each([
      ["signing in", "/api/auth/sign-in/email", 70_000],
      ["everything else", "/v1/goals", 1_100_000],
      ["a batch from a device", "/v1/sync/batch", 6_000_000],
      ["a file", "/v1/imports/transactions/preview", 12_000_000],
    ])("reads no more than is needed for %s", async (_case, path, size) => {
      const body = JSON.stringify({ email: "owner@example.com", password: "a".repeat(size) });
      const app = appFor(attacker);
      const told = await send(app, { method: "POST", path, body });
      expect(told.status).toBe(413);
      expect(told.body.code).toBe(PROBLEM_CODES.payloadTooLarge);
      // Neither when the size is not told beforehand.
      const streamed = request(app).post(path).set("Origin", WEB_ORIGIN).set("Content-Type", "application/json").set("Transfer-Encoding", "chunked");
      for (let sent = 0; sent < body.length; sent += 65_536) streamed.write(body.slice(sent, sent + 65_536));
      expect((await streamed).status).toBe(413);
    });

    it("says that it cannot read a body that is packed or written in another way", async () => {
      const app = appFor(attacker);
      for (const path of ["/api/auth/sign-in/email", "/v1/goals"]) {
        for (const headers of [{ "Content-Encoding": "zstd" }, { "Content-Type": "application/json; charset=klingon" }]) {
          const answer = await request(app).post(path).set({ Origin: WEB_ORIGIN, "Content-Type": "application/json", ...headers }).send("{}");
          expect(answer.status, `${path} ${JSON.stringify(headers)}`).toBe(400);
        }
      }
    });
  });

  it("never sees a secret in an answer, not even their own", async () => {
    const app = appFor(victim);
    const secrets = await read<{ secret: string }>(sql`
      select unnest(array[a.password, s.token, p.public_key, p.credential_id, t.secret, t.backup_codes]) as secret
      from auth_accounts a join auth_sessions s on s.user_id = a.user_id join auth_passkeys p on p.user_id = a.user_id join auth_two_factors t on t.user_id = a.user_id
      union all select thesis from journal_entries union all select question from assistant_messages
    `);
    // The seed has short words for some of them, so the names of the fields are looked for as well.
    const values = secrets.map(({ secret }) => secret).filter((secret) => secret.length > 12);
    expect(values.length).toBeGreaterThan(3);
    let answered = 0;
    for (const [method, pattern] of patterns()) {
      if (method !== "GET" || pattern.includes(":") || pattern === "/v1/openapi.json") continue;
      const { text, status } = await send(app, { method, path: pattern });
      if (status === 200) answered += 1;
      for (const value of values) expect(text, pattern).not.toContain(value);
      expect(text, pattern).not.toMatch(/"(?:password|token|secret|backupCodes|p256dh|auth|keyVersion|payloadHash|sessionId)":/);
    }
    expect(answered).toBeGreaterThan(20);
  });

  it("gets no answer that a browser could run or keep", async () => {
    const app = appFor(victim);
    for (const [method, pattern] of patterns()) {
      if (method !== "GET" || pattern.includes(":")) continue;
      const { headers } = await send(app, { method, path: pattern });
      expect(headers["content-type"], pattern).toMatch(/^(?:application\/(?:json|problem\+json|vnd\.oai\.openapi\+json)|text\/csv)/);
      expect(headers["content-security-policy"], pattern).toContain("default-src 'none'");
      expect(headers, pattern).toMatchObject({ "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });
      expect(headers["x-powered-by"]).toBeUndefined();
    }
  });
});

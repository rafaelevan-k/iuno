import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { readApiConfig } from "@iuno/config";
import { RecommendationJobEventSchema, RecommendationJobSchema, type RecommendationJob, type RecommendationJobEvent, type RiskQuestionnaire } from "@iuno/contracts";
import { JobRepository, RecommendationRepository } from "@iuno/db";
import { auditEvents, recommendationJobEvents, recommendationRequests, recommendations } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { addMonths } from "@iuno/domain/goals";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp, type CreateAppOptions } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { createJobDefinitions } from "../jobs/definitions.js";
import { JobError } from "../jobs/job.js";
import { Jobs } from "../jobs/jobs.js";
import { browser, signedInAs } from "../testing/browser.js";
import { EVENT_STREAM_DEFAULTS } from "../http/event-stream.js";
import { createRecommendation, STAGE_LIMITS_MS, TOTAL_LIMIT_MS } from "./create.js";
import { CREATE_RECOMMENDATION } from "./service.js";
import { assertPublishable } from "./validate.js";
import { readLog, readProblems } from "../testing/log.js";

vi.mock("./validate.js", { spy: true });

const STAGES = ["data", "eligibility", "scoring", "allocation", "explanation", "validation"];

describe("following a recommendation", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let jobs: Jobs;
  let userId: string;
  const servers: Server[] = [];

  function appFor(id: string, eventStream: CreateAppOptions["eventStream"] = { pollMs: 5 }) {
    return createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(id),
      createUserServices: createUserServices(database.forUser, { jobs }),
      eventStream,
    });
  }
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    // Nothing runs by itself, so a test decides when the work is done.
    jobs = new Jobs({ repository: new JobRepository(database.worker), definitions: createJobDefinitions(database.worker), createDispatcher: () => ({ dispatch: async () => undefined }), random: () => 1 });
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
    await completeProfile();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); })));
  });
  afterAll(() => database?.close());

  const post = (path: string, body: object = {}, from = app) => browser(from).post(path).set("Idempotency-Key", randomUUID()).send(body);
  async function completeProfile() {
    for (const type of ["privacy_notice", "disclaimer"] as const) await post("/v1/consents", { type, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS[type] }).expect(200);
    await post("/v1/profile/financial-baselines", { monthlyIncome: "10000000", monthlyExpenses: "5000000", totalDebt: "0", emergencyFundCurrent: "15000000", investableBudget: "200000" }).expect(201);
    const { version, questions } = (await browser(app).get("/v1/risk-assessments/questionnaire")).body as RiskQuestionnaire;
    await post("/v1/risk-assessments", { questionnaireVersion: version, answers: Object.fromEntries(questions.map(({ id, options }) => [id, options[0]!.id])) }).expect(201);
    await post("/v1/goals", { name: "Rumah", targetAmount: "500000000", targetDate: addMonths(jakartaDateOf(new Date()), 120), priority: 1, targetAllocation: { bond_fund: "100" } }).expect(201);
  }
  const ask = async (body: object = {}): Promise<RecommendationJob> =>
    RecommendationJobSchema.parse((await post("/v1/recommendation-requests", { amount: "200000", confirmedFreeCash: "200000", ...body }).expect(202)).body);
  const readJob = async (id: string) => RecommendationJobSchema.parse((await browser(app).get(`/v1/recommendation-jobs/${id}`).expect(200)).body);
  const cancel = async (id: string) => RecommendationJobSchema.parse((await post(`/v1/recommendation-jobs/${id}/cancel`).expect(200)).body);
  const queuedJobs = async () => (await database.db.execute(sql`select id from jobs where status = 'queued' and type = ${CREATE_RECOMMENDATION} order by created_at`) as { rows: { id: string }[] }).rows.map(({ id }) => id);
  const makeDue = () => database.db.execute(sql`update jobs set run_after = now() where status = 'queued'`);
  const workOut = (requestId: string, options?: Parameters<typeof createRecommendation>[2]) => createRecommendation(database.worker, { requestId, userId, traceId: "job:test" }, options);
  const describeEvents = (events: readonly RecommendationJobEvent[]) => events.map((event) => event.type === "stage" ? event.stage : "reason" in event ? `${event.type}: ${event.reason}` : event.type);
  const published = () => database.db.select().from(recommendations);

  /** Lets `perform` happen when the stage before this one is done, or just before publishing. Tells how often the worker reported. */
  function before(stage: string, perform: () => Promise<unknown>) {
    const start = RecommendationRepository.prototype.withRequestTransaction;
    let reports = 0;
    // The worker opens one transaction per stage, and one to publish.
    vi.spyOn(RecommendationRepository.prototype, "withRequestTransaction").mockImplementation(async function (this: RecommendationRepository, context, work) {
      if (context.actorType === "worker" && [...STAGES, "completed"][reports++] === stage) await perform();
      return start.call(this, context, work) as never;
    });
    return () => reports;
  }

  async function listen(from = app): Promise<string> {
    const server = from.listen(0, "127.0.0.1");
    servers.push(server);
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    // `fetch` refuses the ports of some old protocols. The highest is 10080, and Windows can hand out any of them.
    return port > 10_080 ? `http://127.0.0.1:${port}` : listen(from);
  }
  /** Reads a stream the way an EventSource does. */
  async function follow(url: string, id: string, { after, until = () => false }: { after?: number; until?: (event: RecommendationJobEvent) => boolean } = {}) {
    const response = await fetch(`${url}/v1/recommendation-jobs/${id}/events`, { headers: after === undefined ? {} : { "Last-Event-ID": String(after) } });
    const events: RecommendationJobEvent[] = [];
    let text = "";
    if (response.body !== null) {
      const decoder = new TextDecoder();
      reading: for await (const chunk of response.body) {
        text += decoder.decode(chunk, { stream: true });
        const messages = text.split("\n\n").slice(0, -1).filter((message) => message.startsWith("id: "));
        for (const message of messages.slice(events.length)) {
          const [idLine, dataLine] = message.split("\n") as [string, string];
          const event = RecommendationJobEventSchema.parse(JSON.parse(dataLine.replace("data: ", "")));
          expect(idLine).toBe(`id: ${event.sequence}`);
          events.push(event);
          // Leaving the loop closes the connection.
          if (until(event)) break reading;
        }
      }
    }
    return { status: response.status, headers: response.headers, events, text };
  }

  describe("progress", () => {
    it("names every stage once, in order, and then the outcome", async () => {
      const { id, events } = await ask();
      expect(events).toEqual([]);
      await workOut(id);
      const job = await readJob(id);
      expect(describeEvents(job.events)).toEqual([...STAGES, "completed"]);
      expect(job.events.map(({ sequence }) => sequence)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(job.events.at(-1)).toMatchObject({ type: "completed", recommendationId: job.recommendationId });
      expect(job.completedAt).not.toBeNull();
      expect([...job.events].sort((left, right) => left.at.localeCompare(right.at))).toEqual(job.events);
    });

    it("shows in its status what kind of work it is at", async () => {
      const { id } = await ask();
      const seen: Record<string, string> = {};
      const report = RecommendationRepository.prototype.reportProgress;
      vi.spyOn(RecommendationRepository.prototype, "reportProgress").mockImplementation(async function (this: RecommendationRepository, requestId, progress) {
        const moved = await report.call(this, requestId, progress);
        const found = await this.findRequest(requestId);
        seen[progress.type === "stage" ? progress.stage : progress.type] = found!.status;
        return moved;
      });
      await workOut(id);
      expect(seen).toEqual({ data: "evaluating", eligibility: "evaluating", scoring: "evaluating", allocation: "evaluating", explanation: "synthesizing", validation: "validating", completed: "completed" });
    });

    it("says nothing about the outcome before it was checked", async () => {
      const fund = await seedInstrument(database.db, { assetClass: "bond_fund", name: "Obligasi Prima", issuerOrManager: "Manajer" });
      await seedMarketSnapshot(database.db, fund.id, { unitPrice: "1500", asOf: new Date() });
      const { id } = await ask();
      await workOut(id);
      const rows = await database.db.select().from(recommendationJobEvents);
      expect(Object.keys(rows[0]!).sort()).toEqual(["createdAt", "reason", "recommendationRequestId", "sequence", "stage", "type"]);
      expect((await readJob(id)).events.slice(0, -1).every((event) => Object.keys(event).sort().join() === "at,sequence,stage,type")).toBe(true);
    });
  });

  describe("the event stream", () => {
    it("sends what happened, then what happens, and closes after the last event", async () => {
      const { id } = await ask();
      const url = await listen();
      const following = follow(url, id);
      await workOut(id);
      const { status, headers, events, text } = await following;
      expect(status).toBe(200);
      expect(headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
      expect(headers.get("cache-control")).toBe("no-store, no-transform");
      expect(text).toMatch(/^retry: 1000\n\n/);
      expect(describeEvents(events)).toEqual([...STAGES, "completed"]);
      expect(events).toEqual((await readJob(id)).events);
    });

    it("loses nothing when the connection breaks", async () => {
      const { id } = await ask();
      const url = await listen();
      const leaveAt = (stage: string) => (event: RecommendationJobEvent) => event.type === "stage" && event.stage === stage;
      let first: RecommendationJobEvent[] = [];
      // The client is away while the last stages are done.
      before("allocation", async () => {
        first = (await follow(url, id, { until: leaveAt("scoring") })).events;
      });
      await workOut(id);
      expect(describeEvents(first)).toEqual(["data", "eligibility", "scoring"]);
      const second = await follow(url, id, { after: first.at(-1)!.sequence });
      expect(describeEvents(second.events)).toEqual(["allocation", "explanation", "validation", "completed"]);
      expect([...first, ...second.events]).toEqual((await readJob(id)).events);
      // And then there is nothing to come back for.
      expect(await follow(url, id, { after: second.events.at(-1)!.sequence })).toMatchObject({ status: 204, events: [] });
    });

    it("keeps a quiet connection open, but not longer than a function may run", async () => {
      const { id } = await ask();
      const url = await listen(appFor(userId, { pollMs: 5, heartbeatMs: 20, maxMs: 300 }));
      const { status, events, text } = await follow(url, id);
      expect(status).toBe(200);
      expect(events).toEqual([]);
      expect(text.split(": still here\n\n").length).toBeGreaterThan(3);
    });

    it("closes when the process stops, or when the database cannot be read", async () => {
      const { id } = await ask();
      const stopping = new AbortController();
      const following = follow(await listen(appFor(userId, { pollMs: 5, stopSignal: stopping.signal })), id);
      setTimeout(() => stopping.abort(), 50);
      expect(await following).toMatchObject({ status: 200, events: [] });

      const url = await listen();
      vi.spyOn(RecommendationRepository.prototype, "listEvents").mockResolvedValueOnce([]).mockRejectedValue(new Error("password=secret"));
      expect(await follow(url, id)).toMatchObject({ status: 200, events: [] });
      expect(readProblems()).toEqual(["stream_cut_short"]);
      expect(JSON.stringify(readLog())).not.toContain("secret");
    });

    it("stops looking when the client leaves", async () => {
      const { id } = await ask();
      const url = await listen(appFor(userId, { pollMs: 5 }));
      const listEvents = vi.spyOn(RecommendationRepository.prototype, "listEvents");
      const leaving = new AbortController();
      const response = await fetch(`${url}/v1/recommendation-jobs/${id}/events`, { signal: leaving.signal });
      expect(response.status).toBe(200);
      await vi.waitFor(() => expect(listEvents.mock.calls.length).toBeGreaterThan(3));
      leaving.abort();
      await new Promise((resolve) => setTimeout(resolve, 100));
      const looked = listEvents.mock.calls.length;
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(listEvents).toHaveBeenCalledTimes(looked);
    });

    it("does not guess where a client was", async () => {
      const { id } = await ask();
      for (const value of ["abc", "-1", "1.5"]) {
        const { body } = await browser(app).get(`/v1/recommendation-jobs/${id}/events`).set("Last-Event-ID", value).expect(400);
        expect(body.errors[0].path).toEqual(["headers", "last-event-id"]);
      }
    });
  });

  describe("cancelling", () => {
    it.each([...STAGES, "completed"])("publishes nothing when it is cancelled during the work, before %s", async (stage) => {
      const { id } = await ask();
      const countReports = before(stage, () => cancel(id));
      // There is nothing to try again.
      expect(await jobs.run((await queuedJobs())[0]!)).toBe("succeeded");
      expect(await published()).toEqual([]);
      const job = await readJob(id);
      expect(job).toMatchObject({ status: "cancelled", completedAt: expect.any(String), recommendationId: null });
      const done = [...STAGES, "completed"].slice(0, [...STAGES, "completed"].indexOf(stage));
      expect(describeEvents(job.events)).toEqual([...done, "cancelled"]);
      // The one that was refused is the last that was tried.
      expect(countReports()).toBe(done.length + 1);
    });

    it("stops one that waits for its turn, and is told once", async () => {
      const { id } = await ask();
      expect(await cancel(id)).toMatchObject({ status: "cancelled" });
      const again = await cancel(id);
      expect(describeEvents(again.events)).toEqual(["cancelled"]);
      expect(await jobs.run((await queuedJobs())[0]!)).toBe("succeeded");
      expect(await published()).toEqual([]);
      const [audited] = await database.db.select().from(auditEvents).where(and(eq(auditEvents.entityId, id), eq(auditEvents.action, "update")));
      expect(audited).toMatchObject({ actorType: "user" });
    });

    it("leaves what was published before", async () => {
      const { id } = await ask();
      await workOut(id);
      expect(await cancel(id)).toMatchObject({ status: "completed", recommendationId: expect.any(String) });
    });
  });

  describe("failing", () => {
    it("gives a stage that hangs another try, and says why it takes longer", async () => {
      const { id } = await ask();
      vi.spyOn(RecommendationRepository.prototype, "findSnapshot").mockImplementationOnce(() => new Promise(() => undefined));
      await expect(workOut(id, { stageLimitsMs: { data: 20 } })).rejects.toThrow(new JobError("TIMEOUT"));
      expect(await published()).toEqual([]);
    });

    it("tells that a timeout or an error is tried again, and in the end that it failed", async () => {
      const { id } = await ask();
      const [jobId] = await queuedJobs();
      vi.spyOn(RecommendationRepository.prototype, "findSnapshot").mockRejectedValueOnce(new JobError("TIMEOUT")).mockRejectedValue(new Error("connection lost"));
      expect(await jobs.run(jobId!)).toBe("retrying");
      expect(await readJob(id)).toMatchObject({ status: "pending", completedAt: null });
      for (const outcome of ["retrying", "dead"]) {
        await makeDue();
        expect(await jobs.run(jobId!)).toBe(outcome);
      }
      const job = await readJob(id);
      expect(job).toMatchObject({ status: "failed", completedAt: expect.any(String) });
      expect(describeEvents(job.events)).toEqual(["data", "retrying: timeout", "data", "retrying: error", "data", "failed: error"]);
    });

    it("does not publish what contradicts itself, nor try it again", async () => {
      const { id } = await ask();
      vi.mocked(assertPublishable).mockImplementationOnce(() => {
        throw new JobError("INVALID_OUTCOME_CASH", { retry: false });
      });
      expect(await jobs.run((await queuedJobs())[0]!)).toBe("dead");
      expect(await published()).toEqual([]);
      expect(describeEvents((await readJob(id)).events)).toEqual([...STAGES, "failed: error"]);
    });

    it("gives up when the whole takes too long, however many attempts are left", async () => {
      const { id } = await ask();
      await database.db.update(recommendationRequests).set({ requestedAt: new Date(Date.now() - TOTAL_LIMIT_MS - 1_000) });
      expect(await jobs.run((await queuedJobs())[0]!)).toBe("dead");
      expect(await readJob(id)).toMatchObject({ status: "failed", events: [{ type: "failed", reason: "timeout" }] });
    });

    it("lets an attempt that is over its time do nothing more", async () => {
      const { id } = await ask();
      const controller = new AbortController();
      before("scoring", async () => controller.abort(new JobError("TIMEOUT")));
      await expect(workOut(id, { signal: controller.signal })).rejects.toThrow("TIMEOUT");
      expect(await published()).toEqual([]);
      expect(describeEvents((await readJob(id)).events)).toEqual(["data", "eligibility", "scoring"]);
    });
  });

  describe("trying again", () => {
    it("asks the same as a new request", async () => {
      const goalId = (await browser(app).get("/v1/goals")).body.items[0].id as string;
      const asked = { goalId, amount: "150000", confirmedFreeCash: "175000", horizonMonths: 36, assetClasses: ["bond_fund"], constraints: { maxRiskLevel: 3, committedPurchases: "5000" } };
      const { id } = await ask(asked);
      await cancel(id);
      const response = await post(`/v1/recommendation-jobs/${id}/retry`).expect(202);
      const again = RecommendationJobSchema.parse(response.body);
      expect(again).toMatchObject({ status: "pending", events: [] });
      expect(again.id).not.toBe(id);
      expect(response.headers.location).toBe(`/v1/recommendation-jobs/${again.id}`);
      const [before, now] = await database.db.select().from(recommendationRequests).orderBy(recommendationRequests.requestedAt);
      const inputOf = ({ goalId, budgetAmount, confirmedFreeCash, horizonMonths, constraints }: typeof recommendationRequests.$inferSelect) => ({ goalId, budgetAmount, confirmedFreeCash, horizonMonths, constraints });
      expect(inputOf(now!)).toEqual(inputOf(before!));
      await workOut(again.id);
      expect(await readJob(again.id)).toMatchObject({ status: "completed" });
      expect(await readJob(id)).toMatchObject({ status: "cancelled", recommendationId: null });
    });

    it("leaves the horizon to Iuno when the first request did", async () => {
      const { id } = await ask();
      await cancel(id);
      await post(`/v1/recommendation-jobs/${id}/retry`).expect(202);
      const constraints = (await database.db.select().from(recommendationRequests)).map((request) => request.constraints);
      expect(constraints).toHaveLength(2);
      for (const { isHorizonGiven } of constraints) expect(isHorizonGiven).toBe(false);
    });

    it("refuses one that still runs or that has an answer", async () => {
      const { id } = await ask();
      const refused = async () => (await post(`/v1/recommendation-jobs/${id}/retry`).expect(409)).body.code as string;
      expect(await refused()).toBe("JOB_CONFLICT");
      await workOut(id);
      expect(await refused()).toBe("JOB_CONFLICT");
      expect(await database.db.select().from(recommendationRequests)).toHaveLength(1);
    });
  });

  it("keeps to the limits in docs/recommendations.md", () => {
    const document = readFileSync(new URL("../../../../docs/recommendations.md", import.meta.url), "utf8");
    const rowOf = (name: string) => document.split(/\r?\n/).find((line) => line.startsWith("|") && line.includes(name) && /(detik|menit)/.test(line)) ?? "";
    for (const [stage, limit] of Object.entries(STAGE_LIMITS_MS)) expect(rowOf(`\`${stage}\``)).toContain(`${limit / 1_000} detik`);
    const { timeoutMs, maxAttempts } = createJobDefinitions(database.worker).find(({ type }) => type === CREATE_RECOMMENDATION)!;
    expect(rowOf("Satu percobaan")).toContain(`${timeoutMs / 60_000} menit`);
    expect(rowOf("Semua percobaan")).toContain(`${TOTAL_LIMIT_MS / 60_000} menit`);
    expect(document).toContain(`Setelah ${maxAttempts} percobaan gagal`);
    expect(document).toContain(`setelah ${EVENT_STREAM_DEFAULTS.maxMs / 1_000} detik`);
  });

  it("is nobody else's business", async () => {
    const { id } = await ask();
    const other = appFor((await seedUser(database.db)).id);
    await browser(other).get(`/v1/recommendation-jobs/${id}`).expect(404);
    await browser(other).get(`/v1/recommendation-jobs/${id}/events`).expect(404);
    await post(`/v1/recommendation-jobs/${id}/cancel`, {}, other).expect(404);
    await post(`/v1/recommendation-jobs/${id}/retry`, {}, other).expect(404);
    expect(await readJob(id)).toMatchObject({ status: "pending", events: [] });
  });
});

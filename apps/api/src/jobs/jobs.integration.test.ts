import { JobRepository, WORKER_LOST } from "@iuno/db";
import { holdingSnapshots, jobAttempts, jobs as jobTable } from "@iuno/db/schema";
import { createTestDatabase, seedTransaction, seedUser, type TestDatabase } from "@iuno/db/testing";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { ANNOUNCE_REVIEWS, CALCULATE_METRICS, CHECK_ALERTS, createJobDefinitions, DELETE_DUE_ACCOUNTS, DELETE_EXPIRED_RECORDS, DETECT_BEHAVIOR, RECORD_PORTFOLIO_VALUES, recurringJobs } from "./definitions.js";
import { defineJob, JobError, retryDelayMs, type JobContext } from "./job.js";
import { Jobs, type JobDispatcher } from "./jobs.js";
import { createLocalDispatcher } from "./local-dispatcher.js";
import { readLog, readProblems } from "../testing/log.js";

describe("jobs", () => {
  let database: TestDatabase;
  let sent: { jobId: string; delayMs: number }[];
  let dispatch: JobDispatcher["dispatch"];
  const work = vi.fn<(payload: { name: string }, context: JobContext) => Promise<void>>();
  const definition = defineJob({ type: "greet", payload: z.strictObject({ name: z.string() }), maxAttempts: 3, timeoutMs: 200, run: work });

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    work.mockReset().mockResolvedValue(undefined);
    sent = [];
    dispatch = async (jobId, delayMs) => { sent.push({ jobId, delayMs }); };
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => database.close());

  const createJobs = (options: Partial<ConstructorParameters<typeof Jobs>[0]> = {}) => new Jobs({
    repository: new JobRepository(database.worker),
    definitions: [definition],
    createDispatcher: () => ({ dispatch: (...call) => dispatch(...call) }),
    random: () => 1,
    ...options,
  });
  const stored = async (id: string) => (await database.db.select().from(jobTable).where(eq(jobTable.id, id)))[0]!;
  const attemptsOf = (id: string) => database.db
    .select({ number: jobAttempts.number, status: jobAttempts.status, errorCode: jobAttempts.errorCode })
    .from(jobAttempts).where(eq(jobAttempts.jobId, id)).orderBy(asc(jobAttempts.number));
  const change = (id: string, values: Record<string, unknown>) => database.db.update(jobTable).set(values).where(eq(jobTable.id, id));
  const makeDue = (id: string) => change(id, { runAfter: sql`now()` });

  it("runs a job once although its message arrives twice", async () => {
    const jobs = createJobs();
    const user = await seedUser(database.db);
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" }, userId: user.id });
    expect(sent).toEqual([{ jobId: id, delayMs: 0 }]);

    expect(await Promise.all([jobs.run(id), jobs.run(id)])).toEqual(expect.arrayContaining(["succeeded", "skipped"]));
    expect(await jobs.run(id)).toBe("skipped");
    expect(work).toHaveBeenCalledTimes(1);
    expect(work).toHaveBeenCalledWith({ name: "Iuno" }, expect.objectContaining({ jobId: id, attempt: 1, userId: user.id }));
    expect(await stored(id)).toMatchObject({ status: "succeeded", attempts: 1, lockedUntil: null, finishedAt: expect.any(Date) });
  });

  it("stops an attempt before the host would, and tries again", async () => {
    let lockedForMs = NaN;
    const stopped = vi.fn();
    work.mockImplementation(async (_payload, { jobId, signal }) => {
      signal.addEventListener("abort", stopped);
      lockedForMs = (await stored(jobId)).lockedUntil!.getTime() - Date.now();
      await new Promise(() => undefined);
    });
    const jobs = createJobs({ definitions: [{ ...definition, timeoutMs: 600_000 }], longestMs: 200 });
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    expect(await jobs.run(id)).toBe("retrying");
    expect(stopped).toHaveBeenCalledTimes(1);
    // Whoever takes over from a lost process does not wait for as long as the job itself would allow.
    expect(lockedForMs).toBeLessThan(60_000);
    expect(await attemptsOf(id)).toEqual([{ number: 1, status: "failed", errorCode: "TIMEOUT" }]);
  });

  it("accepts the same work once, also after it has run", async () => {
    const jobs = createJobs();
    const work = { type: "greet", payload: { name: "Iuno" }, dedupeKey: "2026-12-23" };
    const first = await jobs.enqueue(work);
    await jobs.run(first.id);

    expect(await jobs.enqueue(work)).toEqual({ id: first.id, created: false });
    expect(sent).toHaveLength(1);
    expect((await jobs.enqueue({ ...work, dedupeKey: "2026-12-24" })).created).toBe(true);
  });

  it("does not start a job before it is due", async () => {
    const jobs = createJobs();
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" }, delayMs: 60_000 });
    expect(sent).toEqual([{ jobId: id, delayMs: 60_000 }]);
    expect(await jobs.run(id)).toBe("skipped");
    await makeDue(id);
    expect(await jobs.run(id)).toBe("succeeded");
  });

  it("retries later each time and then moves the job to the dead letters", async () => {
    work.mockRejectedValueOnce(new Error("secret amount 5000000")).mockRejectedValue(new JobError("SOURCE_DOWN"));
    const jobs = createJobs();
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });

    expect(await jobs.run(id)).toBe("retrying");
    expect(await stored(id)).toMatchObject({ status: "queued", errorCode: "UNEXPECTED" });
    // Before its time nothing happens, even when a message comes.
    expect(await jobs.run(id)).toBe("skipped");
    await makeDue(id);
    expect(await jobs.run(id)).toBe("retrying");
    await makeDue(id);
    expect(await jobs.run(id)).toBe("dead");

    expect(sent.map(({ delayMs }) => delayMs)).toEqual([0, 30_000, 60_000]);
    expect(await stored(id)).toMatchObject({ status: "dead", attempts: 3, errorCode: "SOURCE_DOWN", finishedAt: expect.any(Date) });
    expect(await attemptsOf(id)).toEqual([
      { number: 1, status: "failed", errorCode: "UNEXPECTED" },
      { number: 2, status: "failed", errorCode: "SOURCE_DOWN" },
      { number: 3, status: "failed", errorCode: "SOURCE_DOWN" },
    ]);
    await jobs.tick();
    expect(await jobs.run(id)).toBe("skipped");
    expect(work).toHaveBeenCalledTimes(3);
    expect(readProblems()).toEqual(["job_failed", "job_retried", "job_failed", "job_retried", "job_failed", "job_given_up"]);
    expect(readLog()[0]).toMatchObject({ jobId: id, jobType: "greet", attempt: 1, errorType: "Error", traceId: id });
    expect(JSON.stringify(readLog())).not.toContain("5000000");
  });

  it("gives up at once when trying again cannot help", async () => {
    work.mockRejectedValue(new JobError("NOT_ALLOWED", { retry: false }));
    const jobs = createJobs();
    const refused = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    const malformed = await jobs.enqueue({ type: "greet", payload: { nama: "Iuno" } });
    expect(await jobs.run(refused.id)).toBe("dead");
    expect(await jobs.run(malformed.id)).toBe("dead");
    expect(await stored(malformed.id)).toMatchObject({ errorCode: "INVALID_PAYLOAD" });
    // A type can disappear between two versions of the API.
    const old = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    expect(await createJobs({ definitions: [] }).run(old.id)).toBe("dead");
    await expect(jobs.enqueue({ type: "unknown" })).rejects.toThrow("Unknown job type");
  });

  it("stops waiting for a job that is over its time", async () => {
    let signal: AbortSignal | undefined;
    work.mockImplementation((_payload, context) => {
      signal = context.signal;
      return new Promise(() => undefined);
    });
    const jobs = createJobs();
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    expect(await jobs.run(id)).toBe("retrying");
    expect(signal?.aborted).toBe(true);
    expect(await stored(id)).toMatchObject({ errorCode: "TIMEOUT" });
  });

  it("recovers a job whose worker is gone, and ignores that worker when it comes back", async () => {
    const finish: (() => void)[] = [];
    work.mockImplementation(() => new Promise((resolve) => { finish.push(resolve); }));
    const jobs = createJobs({ definitions: [{ ...definition, timeoutMs: 60_000 }] });
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    const lost = jobs.run(id);
    await vi.waitFor(() => expect(work).toHaveBeenCalledTimes(1));

    // Still within its time: nobody takes it away.
    await jobs.tick();
    expect(await stored(id)).toMatchObject({ status: "running" });
    await change(id, { lockedUntil: sql`now() - interval '1 second'` });
    await jobs.tick();
    expect(sent.at(-1)).toEqual({ jobId: id, delayMs: 0 });
    expect(await stored(id)).toMatchObject({ status: "queued", errorCode: WORKER_LOST });

    const replacement = jobs.run(id);
    await vi.waitFor(() => expect(work).toHaveBeenCalledTimes(2));
    finish[0]?.();
    expect(await lost).toBe("superseded");
    expect(await stored(id)).toMatchObject({ status: "running" });
    finish[1]?.();
    expect(await replacement).toBe("succeeded");
    expect((await attemptsOf(id)).map(({ status }) => status)).toEqual(["lost", "succeeded"]);
    expect(await stored(id)).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("gives up a job that loses its worker every time", async () => {
    const jobs = createJobs();
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    await change(id, { status: "running", attempts: 3, lockedUntil: sql`now() - interval '1 second'` });
    sent = [];
    await jobs.tick();
    expect(await stored(id)).toMatchObject({ status: "dead", errorCode: WORKER_LOST });
    expect(sent).toEqual([]);
  });

  it("tells the job about each attempt that failed, and whether another follows", async () => {
    const onFailure = vi.fn().mockResolvedValue(undefined);
    const jobs = createJobs({ definitions: [{ ...definition, onFailure }] });
    const user = await seedUser(database.db);
    const enqueue = async () => (await jobs.enqueue({ type: "greet", payload: { name: "Iuno" }, userId: user.id })).id;

    const reported = (jobId: string, code: string, willRetry: boolean) => [{ name: "Iuno" }, { jobId, traceId: jobId, userId: user.id, code, willRetry }];
    const failed = await enqueue();
    for (const [error, outcome] of [[new Error("not now"), "retrying"], [new JobError("SLOW"), "retrying"], [new Error("not now"), "dead"]] as const) {
      work.mockRejectedValueOnce(error);
      await makeDue(failed);
      expect(await jobs.run(failed)).toBe(outcome);
    }
    expect(onFailure.mock.calls).toEqual([reported(failed, "UNEXPECTED", true), reported(failed, "SLOW", true), reported(failed, "UNEXPECTED", false)]);

    onFailure.mockClear();
    const lost = await enqueue();
    for (const attempts of [1, 3]) {
      await change(lost, { status: "running", attempts, lockedUntil: sql`now() - interval '1 second'` });
      await jobs.tick();
      await jobs.tick();
    }
    expect(onFailure.mock.calls).toEqual([reported(lost, WORKER_LOST, true), reported(lost, WORKER_LOST, false)]);
  });

  it("stays given up when telling so fails", async () => {
    const jobs = createJobs({ definitions: [{ ...definition, onFailure: vi.fn().mockRejectedValue(new Error("no connection")) }] });
    work.mockRejectedValue(new JobError("USELESS", { retry: false }));
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    expect(await jobs.run(id)).toBe("dead");
    expect(await stored(id)).toMatchObject({ status: "dead", errorCode: "USELESS" });
  });

  it("sends a message again when the first one never arrived", async () => {
    dispatch = async () => { throw new Error("no connection"); };
    const jobs = createJobs();
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    dispatch = async (jobId, delayMs) => { sent.push({ jobId, delayMs }); };
    await jobs.tick();
    expect(sent).toEqual([]);
    await change(id, { runAfter: sql`now() - interval '3 minutes'` });
    await jobs.tick();
    expect(sent).toEqual([{ jobId: id, delayMs: 0 }]);
  });

  it("starts recurring work once per period", async () => {
    const jobs = createJobs({
      definitions: createJobDefinitions(database.worker),
      recurring: [...recurringJobs, { type: "never", periodOf: () => null }],
    });
    const started = async () => {
      const ids = sent.splice(0).map(({ jobId }) => jobId);
      return Promise.all(ids.map(async (id) => [(await stored(id)).type, await jobs.run(id)]));
    };
    await jobs.tick(new Date("2026-12-23T08:05:00Z"));
    await jobs.tick(new Date("2026-12-23T08:59:00Z"));
    expect(await started()).toEqual([[DELETE_EXPIRED_RECORDS, "succeeded"], [DELETE_DUE_ACCOUNTS, "succeeded"], [RECORD_PORTFOLIO_VALUES, "succeeded"], [CHECK_ALERTS, "succeeded"], [CALCULATE_METRICS, "succeeded"], [DETECT_BEHAVIOR, "succeeded"], [ANNOUNCE_REVIEWS, "succeeded"]]);
    await jobs.tick(new Date("2026-12-23T09:00:00Z"));
    expect(await started()).toEqual([[DELETE_EXPIRED_RECORDS, "succeeded"], [DELETE_DUE_ACCOUNTS, "succeeded"]]);
    // Midnight in Jakarta: the day before can be valued.
    await jobs.tick(new Date("2026-12-23T17:00:00Z"));
    expect((await started()).map(([type]) => type)).toContain(RECORD_PORTFOLIO_VALUES);
  });

  it("records the daily values of everybody", async () => {
    for (const user of [await seedUser(database.db), await seedUser(database.db)]) await seedTransaction(database.db, user.id, { occurredAt: new Date(Date.now() - 2 * 86_400_000) });
    await seedUser(database.db);
    const jobs = createJobs({ definitions: createJobDefinitions(database.worker) });
    const { id } = await jobs.enqueue({ type: RECORD_PORTFOLIO_VALUES });
    expect(await jobs.run(id)).toBe("succeeded");
    const values = await database.db.select({ userId: holdingSnapshots.userId, totalValue: holdingSnapshots.totalValue }).from(holdingSnapshots);
    expect(values.map(({ totalValue }) => totalValue)).toEqual(Array(4).fill("250000.00"));
    expect(new Set(values.map(({ userId }) => userId)).size).toBe(2);
  });

  it("deletes finished jobs after a while, dead letters last", async () => {
    const jobs = createJobs({ definitions: [definition, ...createJobDefinitions(database.worker)] });
    const add = async (status: string, days: number) => {
      const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
      await change(id, { status, finishedAt: sql`now() - ${days} * interval '1 day'` });
      return id;
    };
    const kept = [await add("succeeded", 6), await add("dead", 60)];
    await add("succeeded", 8);
    await add("dead", 91);
    const { id } = await jobs.enqueue({ type: DELETE_EXPIRED_RECORDS });
    expect(await jobs.run(id)).toBe("succeeded");
    const left = await database.db.select({ id: jobTable.id }).from(jobTable);
    expect(left.map((job) => job.id).sort()).toEqual([...kept, id].sort());
  });

  it("runs jobs in this process and lets them end when it stops", async () => {
    let finish: () => void = () => undefined;
    work.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const jobs = createJobs({ createDispatcher: createLocalDispatcher, definitions: [{ ...definition, timeoutMs: 60_000 }] });
    const { id } = await jobs.enqueue({ type: "greet", payload: { name: "Iuno" } });
    const later = await jobs.enqueue({ type: "greet", payload: { name: "later" }, delayMs: 5_000 });
    await vi.waitFor(() => expect(work).toHaveBeenCalledTimes(1));
    const closed = jobs.close();
    finish();
    await closed;
    expect(await stored(id)).toMatchObject({ status: "succeeded" });
    expect(await stored(later.id)).toMatchObject({ status: "queued" });
  });
});

describe("retryDelayMs", () => {
  it("doubles up to an hour, with a random half", () => {
    expect([1, 2, 3, 20].map((attempt) => retryDelayMs(attempt, () => 1))).toEqual([30_000, 60_000, 120_000, 3_600_000]);
    expect(retryDelayMs(1, () => 0)).toBe(15_000);
  });
});

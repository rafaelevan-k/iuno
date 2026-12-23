import { createHash, createHmac } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createJobWorkerRouter, createQStashDispatcher, RUN_PATH, TICK_PATH } from "./qstash.js";

const JOB_ID = "8859f13a-4be4-4260-baae-d45f1b1ec37e";
const WORKER_URL = "https://api.iuno.example";
const config = readApiConfig({
  NODE_ENV: "test",
  REQUEST_LOGGING: "false",
  JOB_DRIVER: "qstash",
  JOB_WORKER_URL: WORKER_URL,
  QSTASH_TOKEN: "test-token",
  QSTASH_CURRENT_SIGNING_KEY: "current-test-key",
  QSTASH_NEXT_SIGNING_KEY: "next-test-key",
});
if (config.jobs.driver !== "qstash") throw new Error("Expected the QStash driver");
const qstash = config.jobs;

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Signs like QStash does: an HS256 token that covers the address and the text. */
function sign(body: string, { path = RUN_PATH, key = "current-test-key", ageSeconds = 0 } = {}) {
  const now = Math.floor(Date.now() / 1_000) - ageSeconds;
  const content = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: "Upstash", sub: `${WORKER_URL}${path}`, iat: now, nbf: now, exp: now + 300, jti: "jwt_test",
    body: createHash("sha256").update(body).digest("base64url"),
  })}`;
  return `${content}.${createHmac("sha256", key).update(content).digest("base64url")}`;
}

describe("job worker endpoints", () => {
  const start = () => {
    const jobs = { run: vi.fn(async () => "succeeded" as const), tick: vi.fn(async () => undefined) };
    const app = createApp({ config, jobWorkerRouter: createJobWorkerRouter(qstash, jobs) });
    const send = (path: string, body: string, signature?: string) => {
      const sent = request(app).post(path).set("Content-Type", "application/json");
      return (signature === undefined ? sent : sent.set("Upstash-Signature", signature)).send(body);
    };
    return { app, jobs, send };
  };
  const body = JSON.stringify({ jobId: JOB_ID });

  it("runs the job that a signed message names", async () => {
    const { jobs, send } = start();
    const response = await send(RUN_PATH, body, sign(body)).expect(200);
    expect(response.body).toEqual({ outcome: "succeeded" });
    expect(jobs.run).toHaveBeenCalledWith(JOB_ID);
    // While a key is being replaced, both are in use.
    await send(RUN_PATH, body, sign(body, { key: "next-test-key" })).expect(200);
    await send(TICK_PATH, "", sign("", { path: TICK_PATH })).expect(200);
    expect(jobs.tick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no signature", undefined],
    ["something that is no signature", "abc"],
    ["another key", sign(body, { key: "stolen" })],
    ["a signature for other text", sign("{}")],
    ["a signature for another address", sign(body, { path: TICK_PATH })],
    ["an old signature", sign(body, { ageSeconds: 3_600 })],
  ])("refuses a message with %s", async (_name, signature) => {
    const { jobs, send } = start();
    const response = await send(RUN_PATH, body, signature).expect(401);
    expect(response.body.code).toBe(PROBLEM_CODES.authenticationRequired);
    expect(jobs.run).not.toHaveBeenCalled();
    await send(TICK_PATH, body, signature === undefined ? undefined : sign(body, { path: RUN_PATH })).expect(401);
    expect(jobs.tick).not.toHaveBeenCalled();
  });

  it("refuses a signed message that names no job", async () => {
    const { jobs, send } = start();
    for (const wrong of ["", "nonsense", '{"jobId":"1"}']) await send(RUN_PATH, wrong, sign(wrong)).expect(400);
    expect(jobs.run).not.toHaveBeenCalled();
  });

  it("answers with an error when the job could not be looked at, so the message comes again", async () => {
    const { jobs, send } = start();
    jobs.run.mockRejectedValue(new Error("database is down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await send(RUN_PATH, body, sign(body)).expect(500);
    vi.restoreAllMocks();
  });
});

describe("createQStashDispatcher", () => {
  it("asks for a call back after the delay, rounded up", async () => {
    const publishJSON = vi.fn(async () => ({ messageId: "1" }));
    await createQStashDispatcher(qstash, { publishJSON } as never)(async () => undefined).dispatch(JOB_ID, 1_200);
    expect(publishJSON).toHaveBeenCalledWith(expect.objectContaining({ url: `${WORKER_URL}/v1/jobs/run`, body: { jobId: JOB_ID }, delay: 2 }));
  });
});

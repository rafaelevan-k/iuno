import type { JobConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import { Client, Receiver } from "@upstash/qstash";
import { Router, text, type RequestHandler } from "express";
import { z } from "zod";

import { ApiError } from "../http/errors.js";
import type { CreateJobDispatcher, Jobs } from "./jobs.js";

type QStashConfig = Extract<JobConfig, { driver: "qstash" }>;

export const RUN_PATH = "/v1/jobs/run";
/** Called on a schedule that is set up in the Upstash console. */
export const TICK_PATH = "/v1/jobs/tick";

/**
 * Lets QStash call the API back. There is no deduplication ID on purpose: the
 * database ignores a second message, and `tick` must be able to send one again.
 */
export const createQStashDispatcher = ({ token, url, workerUrl }: QStashConfig, publisher: Pick<Client, "publishJSON"> = new Client({ token, ...(url ? { baseUrl: url } : {}) })): CreateJobDispatcher => () => ({
  dispatch: async (jobId, delayMs) => {
    // Rounded up, because a job that comes early finds that it is not due yet.
    await publisher.publishJSON({ url: `${workerUrl}${RUN_PATH}`, body: { jobId }, delay: Math.ceil(delayMs / 1_000), retries: 3 });
  },
});

const RunMessageSchema = z.strictObject({ jobId: z.uuid() });

/** Mount before the router that asks for a session: QStash proves itself with a signature instead. */
export function createJobWorkerRouter({ signingKeys, workerUrl }: QStashConfig, jobs: Pick<Jobs, "run" | "tick">) {
  const receiver = new Receiver({ currentSigningKey: signingKeys.current, nextSigningKey: signingKeys.next });
  const router = Router();

  const verify = (path: string): RequestHandler => async (request, _response, next) => {
    // The signature covers the exact text and this address, so one made for another endpoint is refused.
    const body = typeof request.body === "string" ? request.body : "";
    const genuine = await receiver.verify({ signature: request.get("Upstash-Signature") ?? "", body, url: `${workerUrl}${path}` }).catch(() => false);
    if (!genuine) throw new ApiError(PROBLEM_CODES.authenticationRequired, "The signature of this message is missing or not valid.");
    next();
  };
  const rawBody = text({ type: () => true, limit: "16kb", inflate: false });

  // Any answer but 2xx makes QStash deliver again. A job that failed is not a
  // failed delivery: its next attempt is already planned.
  router.post(RUN_PATH, rawBody, verify(RUN_PATH), async (request, response) => {
    const message = RunMessageSchema.safeParse(parseJson(request.body as string));
    if (!message.success) throw new ApiError(PROBLEM_CODES.validationError, "The message does not name a job.");
    response.json({ outcome: await jobs.run(message.data.jobId) });
  });
  router.post(TICK_PATH, rawBody, verify(TICK_PATH), async (_request, response) => {
    await jobs.tick();
    response.json({ outcome: "done" });
  });

  return router;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

import { setTimeout as wait } from "node:timers/promises";

import { PROBLEM_CODES } from "@iuno/contracts";
import type { Request, Response } from "express";
import { z } from "zod";

import { ApiError } from "./errors.js";

export type EventStreamOptions = {
  /** Between two looks for new events. */
  pollMs: number;
  /** Proxies close a connection on which nothing happens. */
  heartbeatMs: number;
  /** Shorter than the time that a serverless function may run; the client connects again. */
  maxMs: number;
  /** Aborted when the process stops. */
  stopSignal?: AbortSignal | undefined;
};

export const EVENT_STREAM_DEFAULTS: EventStreamOptions = { pollMs: 500, heartbeatMs: 15_000, maxMs: 50_000 };

const RECONNECT_MS = 1_000;
const LastEventIdSchema = z.string().regex(/^\d{1,9}$/).transform(Number).default(0);

/** The last event that this client received; 0 for none. */
export function readLastEventId(request: Request): number {
  const result = LastEventIdSchema.safeParse(request.get("Last-Event-ID"));
  if (result.success) return result.data;
  throw new ApiError(PROBLEM_CODES.validationError, undefined, [{ path: ["headers", "last-event-id"], code: "custom", message: "Send the id of the last event that arrived" }]);
}

/**
 * Sends what `read` finds after the given event, until the last one was sent,
 * the client leaves, or the time is up. What happened is read from the database
 * each time, so it does not matter which process it happened in.
 */
export async function streamEvents<Event extends { sequence: number }>(response: Response, { after, read, isLast, options: { pollMs, heartbeatMs, maxMs, stopSignal } }: {
  after: number;
  read: (after: number) => Promise<readonly Event[]>;
  isLast: (event: Event) => boolean;
  options: EventStreamOptions;
}): Promise<void> {
  const left = new AbortController();
  response.once("close", () => left.abort());
  const stop = AbortSignal.any([left.signal, AbortSignal.timeout(maxMs), ...(stopSignal === undefined ? [] : [stopSignal])]);
  response.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    // Compressing or buffering would hold events back.
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  response.write(`retry: ${RECONNECT_MS}\n\n`);

  let last = after;
  let writtenAt = Date.now();
  const write = (text: string) => {
    response.write(text);
    writtenAt = Date.now();
  };
  try {
    while (!stop.aborted) {
      for (const event of await read(last)) {
        last = event.sequence;
        write(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`);
        if (isLast(event)) return;
      }
      if (Date.now() - writtenAt >= heartbeatMs) write(": still here\n\n");
      await wait(pollMs, undefined, { signal: stop }).catch(() => undefined);
    }
  } catch (error) {
    // The answer has begun, so all that is left is to let the client connect again.
    console.error(`An event stream was cut short: ${error instanceof Error ? error.name : typeof error}`);
  } finally {
    response.end();
  }
}

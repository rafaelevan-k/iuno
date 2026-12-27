import { setTimeout as wait } from "node:timers/promises";

import { log } from "@iuno/telemetry/node";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { createClient } from "redis";

import type { CreateRateLimitStore } from "./rate-limits.js";

const CONNECT_TIMEOUT_MS = 2_000;

/**
 * Shares the counts between API processes. Resolves without a connection when
 * Redis is down, so the API still starts, and reconnects by itself.
 */
export async function createRedisRateLimitStore(url: string): Promise<{
  createStore: CreateRateLimitStore;
  close: () => void;
}> {
  // Without a queue, a command fails at once instead of holding the request.
  const client = createClient({ url, disableOfflineQueue: true });
  let reported = false;
  client.on("error", () => {
    // Repeats on every attempt, and the cause can name internal hosts.
    if (!reported) log("redis_unreachable");
    reported = true;
  });
  client.on("ready", () => {
    reported = false;
  });
  await Promise.race([client.connect().catch(() => undefined), wait(CONNECT_TIMEOUT_MS)]);

  return {
    createStore: (name) =>
      new RedisStore({
        prefix: `iuno:rate-limit:${name}:`,
        sendCommand: (...command) => client.sendCommand(command),
      }),
    close: () => client.destroy(),
  };
}

const REQUEST_TIMEOUT_MS = 2_000;

/** The same over the REST API of Upstash, which needs no open connection. */
export function createUpstashRateLimitStore({ url, token }: { url: string; token: string }): {
  createStore: CreateRateLimitStore;
  close: () => void;
} {
  const sendCommand = async (...command: string[]): Promise<RedisReply> => {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const { result, error } = (await response.json()) as { result?: RedisReply; error?: string };
    // The store reads this message: after NOSCRIPT it sends its script again.
    if (!response.ok || result === undefined) throw new Error(error ?? `Upstash answered ${response.status}`);
    return result;
  };

  return {
    createStore: (name) => new RedisStore({ prefix: `iuno:rate-limit:${name}:`, sendCommand }),
    close: () => undefined,
  };
}

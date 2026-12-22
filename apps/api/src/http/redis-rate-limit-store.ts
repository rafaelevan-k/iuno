import { setTimeout as wait } from "node:timers/promises";

import { RedisStore } from "rate-limit-redis";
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
    if (!reported) console.error("Redis is not reachable; retrying in the background");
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

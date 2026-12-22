import { randomUUID } from "node:crypto";

import type { IdempotentRequest, StoredResponse } from "@iuno/db";

import type { IdempotencyStore } from "../http/idempotency.js";

type Entry = { id: string; request: string; response?: StoredResponse };

/** For tests that do not need a database. */
export function createMemoryIdempotencyStore(): IdempotencyStore {
  const entries = new Map<string, Entry>();
  const byId = (id: string) => [...entries.entries()].find(([, entry]) => entry.id === id);

  return {
    async claim(request: IdempotentRequest) {
      const existing = entries.get(request.key);
      if (existing === undefined) {
        const id = randomUUID();
        entries.set(request.key, { id, request: JSON.stringify(request) });
        return { state: "claimed", claimId: id };
      }
      if (existing.request !== JSON.stringify(request)) return { state: "mismatch" };
      return existing.response === undefined
        ? { state: "in_progress" }
        : { state: "completed", response: existing.response };
    },
    async complete(id, response) {
      const entry = byId(id)?.[1];
      if (entry !== undefined) entry.response = response;
    },
    async release(id) {
      const key = byId(id)?.[0];
      if (key !== undefined) entries.delete(key);
    },
  };
}

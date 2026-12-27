import type { SyncOperationInput } from "@iuno/contracts";
import { afterEach, beforeEach } from "vitest";
import { server } from "./server";

export type Sent = { method: string; path: string; key: string | null; ifMatch: string | null; body: unknown };

/** Keeps every change the page sent and everything it loaded, both in order. */
export function recordRequests() {
  const record = {
    sent: [] as Sent[],
    loaded: [] as string[],
    /** The transactions and journal entries among what was sent, one by one. */
    get changes() {
      return record.sent.flatMap(({ path, body }) => path === "/api/v1/sync/batch" ? (body as { operations: SyncOperationInput[] }).operations : []);
    },
  };
  beforeEach(() => {
    record.sent = [];
    record.loaded = [];
    server.events.on("request:start", async ({ request }) => {
      const { pathname, search } = new URL(request.url);
      if (request.method === "GET") {
        record.loaded.push(pathname + search);
        return;
      }
      // Counting how Iuno is used changes nothing of the user.
      if (pathname === "/api/v1/product-events") return;
      const entry: Sent = { method: request.method, path: pathname, key: request.headers.get("Idempotency-Key"), ifMatch: request.headers.get("If-Match"), body: null };
      record.sent.push(entry);
      const text = await request.clone().text();
      entry.body = text ? JSON.parse(text) : null;
    });
  });
  afterEach(() => server.events.removeAllListeners());
  return record;
}

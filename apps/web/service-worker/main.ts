import type { SyncOperationResult } from "@iuno/contracts";
import { postBatch, sendQueue } from "@/lib/offline/send";
import { setUp, type Build } from "./worker";

/** Filled in by `scripts/build-service-worker.mjs`, after Next.js has built the app. */
declare const __BUILD__: Build;

/** The pages check every answer against the contracts, which are too large for here. */
const readResults = (body: unknown) => {
  const { results } = (body ?? {}) as { results?: unknown };
  return Array.isArray(results) ? results as SyncOperationResult[] : null;
};

setUp(self as unknown as ServiceWorkerGlobalScope, __BUILD__, () => sendQueue((operations) => postBatch(operations, readResults)));

import { setUp, type Build } from "./worker";

/** Filled in by `scripts/build-service-worker.mjs`, after Next.js has built the app. */
declare const __BUILD__: Build;

setUp(self as unknown as ServiceWorkerGlobalScope, __BUILD__);

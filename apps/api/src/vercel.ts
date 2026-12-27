import type { StayAwake } from "./app.js";
import { startIuno } from "./start.js";

type RequestContext = { get?: () => { waitUntil?: StayAwake } | undefined };

/** What `waitUntil` of `@vercel/functions` does. That package brings sixteen others with it. */
const stayAwake: StayAwake = (work) =>
  (globalThis as { [key: symbol]: RequestContext | undefined })[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil?.(work);

// Which rules apply depends on it, such as those that keep a preview away from the production database.
if (!process.env.VERCEL_ENV) throw new Error("VERCEL_ENV is missing: let the project expose the system environment variables of Vercel");

/** Vercel gives every request to this app. It starts once for all that the same process answers. */
const { app } = await startIuno({ stayAwake });

export default app;

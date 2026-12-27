import { loadEnvironmentFileIfPresent, readApiConfig } from "@iuno/config";
import { log } from "@iuno/telemetry/node";

import { startIuno } from "./start.js";

loadEnvironmentFileIfPresent(new URL("../../../.env", import.meta.url));

const config = readApiConfig();
const { app, jobs, stopStreams, close } = await startIuno({ config });
const server = app.listen(config.port);

// With QStash, a schedule at Upstash calls the API for this instead.
const TICK_MS = 60_000;
let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  await jobs.tick().catch((error: unknown) => log("jobs_not_checked", {}, error));
  ticking = false;
}
const ticker = config.jobs.driver === "local" ? setInterval(tick, TICK_MS) : undefined;
if (ticker) void tick();

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(ticker);
  stopStreams();
  server.close(async () => {
    await close();
    process.exitCode = 0;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

import {
  loadEnvironmentFileIfPresent,
  readApiConfig,
} from "@iuno/config";
import {
  createDatabaseClient,
  JobRepository,
  pingDatabase,
  WHILE_SOMEBODY_WAITS,
} from "@iuno/db";
import { DEFAULT_PRICE_MAX_AGE_DAYS } from "@iuno/domain/prices";
import { flushTelemetry, log, reportCrashes, startTelemetry } from "@iuno/telemetry/node";

import { createAiRuntime, modelObstacle } from "./ai/runtime.js";
import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { createAuthenticator } from "./auth/authenticate.js";
import { createSignInOptions } from "./auth/sign-in-options.js";
import { createRedisRateLimitStore, createUpstashRateLimitStore } from "./http/redis-rate-limit-store.js";
import { createPriceSources } from "./data-sources/providers.js";
import { createUserServices } from "./http/user-services.js";
import { createJobDefinitions, recurringJobs } from "./jobs/definitions.js";
import { Jobs } from "./jobs/jobs.js";
import { createLocalDispatcher } from "./jobs/local-dispatcher.js";
import { createJobWorkerRouter, createQStashDispatcher } from "./jobs/qstash.js";
import { createPushSender } from "./push/sender.js";

loadEnvironmentFileIfPresent(new URL("../../../.env", import.meta.url));

const config = readApiConfig();
await startTelemetry({ logLevel: config.logLevel, sentry: config.sentry });
reportCrashes();
// Each with the few rights that it needs, once docs/database-roles.md is followed.
const database = createDatabaseClient({ connectionString: config.databaseUrls?.api, ...WHILE_SOMEBODY_WAITS });
// Its own connection in any case: a job may take its time, and nobody waits behind it.
const worker = createDatabaseClient({ connectionString: config.databaseUrls?.worker });
const authConfig = config.auth;
if (authConfig === undefined) {
  console.warn("Sign-in is disabled, so no data can be opened: set IUNO_OWNER_EMAIL and BETTER_AUTH_SECRET in .env");
}
if (config.journalKeys === undefined) console.warn("The journal and the assistant are off: set JOURNAL_ENCRYPTION_KEYS in .env");
if (config.vapid === undefined) console.warn("Notifications to devices are off: make a key with pnpm push:create-key");
const auth =
  authConfig && createAuth({ config: { ...config, auth: authConfig }, db: database.db });
const rateLimitStore =
  config.redisUrl !== undefined ? await createRedisRateLimitStore(config.redisUrl)
  : config.upstashRedis && createUpstashRateLimitStore(config.upstashRedis);
const priceSources = createPriceSources(config);
const ai = createAiRuntime(config.ai);
const aiObstacle = modelObstacle(ai, ai.defaultModel);
if (aiObstacle !== null) {
  const steps = {
    not_configured: "set the API key of the provider in .env",
    no_price: "set the prices of the model in .env",
    not_evaluated: "evaluate it with pnpm ai:eval:live and pnpm ai:eval --save, and start again",
  };
  console.warn(`The default AI model is off, so without another choice recommendations use fixed sentences and the assistant cannot answer: ${steps[aiObstacle]}`);
}
const jobs = new Jobs({
  repository: new JobRepository(worker.db),
  definitions: createJobDefinitions(worker.db, { priceSources, priceMaxAge: { ...DEFAULT_PRICE_MAX_AGE_DAYS, ...config.priceMaxAgeDays }, ai, journalKeys: config.journalKeys, sendPush: config.vapid && createPushSender(config.vapid) }),
  recurring: recurringJobs,
  createDispatcher: config.jobs.driver === "qstash" ? createQStashDispatcher(config.jobs) : createLocalDispatcher,
});

const stopping = new AbortController();
const server = createApp({
  config,
  ...(auth && {
    auth,
    authenticate: createAuthenticator({ auth, db: database.db, ownerEmail: authConfig.ownerEmail }),
    getSignInOptions: createSignInOptions(authConfig, database.db),
  }),
  createUserServices: createUserServices(database.forUser, { priceMaxAgeDays: config.priceMaxAgeDays, priceProviders: priceSources.map(({ provider, callsPerDay }) => ({ name: provider.name, callsPerDay })), jobs, journalKeys: config.journalKeys, ai, vapid: config.vapid }),
  checkReadiness: () => pingDatabase(database.db),
  eventStream: { stopSignal: stopping.signal },
  ...(rateLimitStore && { createRateLimitStore: rateLimitStore.createStore }),
  ...(config.jobs.driver === "qstash" && { jobWorkerRouter: createJobWorkerRouter(config.jobs, jobs) }),
}).listen(config.port);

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
  stopping.abort();
  server.close(async () => {
    await jobs.close();
    rateLimitStore?.close();
    await Promise.all([database.close(), worker.close()]);
    await flushTelemetry();
    process.exitCode = 0;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

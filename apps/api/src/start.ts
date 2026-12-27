import { readApiConfig, type ApiConfig } from "@iuno/config";
import {
  createDatabaseClient,
  JobRepository,
  pingDatabase,
  WHILE_SOMEBODY_WAITS,
} from "@iuno/db";
import { DEFAULT_PRICE_MAX_AGE_DAYS } from "@iuno/domain/prices";
import { flushTelemetry, reportCrashes, startTelemetry } from "@iuno/telemetry/node";
import type { Express } from "express";

import { createAiRuntime, modelObstacle } from "./ai/runtime.js";
import { createApp, type StayAwake } from "./app.js";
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

/** `vercel.json` lets a function run for 300 seconds. A job that stops itself before that is tried again without waiting for its lease. */
const LONGEST_JOB_ON_A_FUNCTION_MS = 280_000;

export type Iuno = {
  app: Express;
  jobs: Jobs;
  /** Ends the answers that stay open, which would hold up a server that wants to stop. */
  stopStreams: () => void;
  close: () => Promise<void>;
};

/** Puts the API together from its settings. It neither listens nor looks after jobs by itself. */
export async function startIuno({ config = readApiConfig(), stayAwake }: { config?: ApiConfig; stayAwake?: StayAwake } = {}): Promise<Iuno> {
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
    ...(config.jobs.driver === "qstash" && { longestMs: LONGEST_JOB_ON_A_FUNCTION_MS }),
    createDispatcher: config.jobs.driver === "qstash" ? createQStashDispatcher(config.jobs) : createLocalDispatcher,
  });

  const stopping = new AbortController();
  const app = createApp({
    config,
    ...(auth && {
      auth,
      authenticate: createAuthenticator({ auth, db: database.db, ownerEmail: authConfig.ownerEmail }),
      getSignInOptions: createSignInOptions(authConfig, database.db),
    }),
    createUserServices: createUserServices(database.forUser, { priceMaxAgeDays: config.priceMaxAgeDays, priceProviders: priceSources.map(({ provider, callsPerDay }) => ({ name: provider.name, callsPerDay })), jobs, journalKeys: config.journalKeys, ai, vapid: config.vapid }),
    checkReadiness: () => pingDatabase(database.db),
    eventStream: { stopSignal: stopping.signal },
    ...(stayAwake && { stayAwake }),
    ...(rateLimitStore && { createRateLimitStore: rateLimitStore.createStore }),
    ...(config.jobs.driver === "qstash" && { jobWorkerRouter: createJobWorkerRouter(config.jobs, jobs) }),
  });

  return {
    app,
    jobs,
    stopStreams: () => stopping.abort(),
    close: async () => {
      await jobs.close();
      rateLimitStore?.close();
      await Promise.all([database.close(), worker.close()]);
      await flushTelemetry();
    },
  };
}

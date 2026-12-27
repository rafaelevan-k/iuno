import type { AiErrorCode, AiRequest } from "@iuno/ai";
import { answerQuestionTruthfully, answerTruthfully, assistantContextOf, contextOf, createFakeProvider } from "@iuno/ai/testing";
import { readApiConfig } from "@iuno/config";
import { createDatabaseClient, JobRepository, pingDatabase, WHILE_SOMEBODY_WAITS } from "@iuno/db";
import { startTelemetry } from "@iuno/telemetry/node";

import { createApp } from "../../app.js";
import { createAuth } from "../../auth/auth.js";
import { createAuthenticator } from "../../auth/authenticate.js";
import { createSignInOptions } from "../../auth/sign-in-options.js";
import type { PriceSource } from "../../data-sources/providers.js";
import { createUserServices } from "../../http/user-services.js";
import { jakartaDateOf, startOfJakartaDate } from "../../jakarta-time.js";
import { createJobDefinitions } from "../../jobs/definitions.js";
import { Jobs } from "../../jobs/jobs.js";
import { createLocalDispatcher } from "../../jobs/local-dispatcher.js";
import { aiRuntimeWith } from "../ai.js";
import type { Command } from "./stack.js";

/*
 * The API in a process of its own, put together as `server.ts` does it. Unlike
 * that one it never reads `.env`, so it cannot reach a real database, model, or
 * source of prices.
 */
const config = readApiConfig();
if (config.databaseUrls === undefined || config.auth === undefined) throw new Error("Started without a database or an owner");
await startTelemetry({ logLevel: config.logLevel, sentry: config.sentry });
const database = createDatabaseClient({ connectionString: config.databaseUrls.api, ...WHILE_SOMEBODY_WAITS });
const worker = createDatabaseClient({ connectionString: config.databaseUrls.worker });
const auth = createAuth({ config: { ...config, auth: config.auth }, db: database.db, rateLimit: false });
let modelFailsWith: AiErrorCode | null = null;
process.on("message", (command: Command) => { modelFailsWith = command.modelFailsWith; });
const answer = (request: AiRequest) => {
  if (modelFailsWith !== null) return { error: modelFailsWith };
  // The two tasks have other contexts, and only one of them reads what the other gets.
  try {
    return { output: answerTruthfully(contextOf(request)) };
  } catch {
    return { output: answerQuestionTruthfully(assistantContextOf(request)) };
  }
};
/** Knows a price of today that is too far off to be stored, so asking it changes nothing. */
const farOff: PriceSource = {
  callsPerDay: 1_000_000,
  provider: {
    name: "eodhd", normalizationVersion: "performance-v1", capabilities: { automatic: true, assetClasses: ["equity"] },
    fetch: async ({ instrumentId }) => [{ recordId: null, payload: { instrumentId } }],
    normalize: ({ payload }) => ({ instrument: { id: String(payload.instrumentId), symbol: null, name: null }, asOf: startOfJakartaDate(jakartaDateOf(new Date())).toISOString(), unitPrice: "1", source: "Laman bursa", issues: [] }),
  },
};
const priceSources = process.env.TEST_PRICE_SOURCE === "true" ? [farOff] : [];
const ai = aiRuntimeWith([createFakeProvider(answer)]);
const jobs = new Jobs({
  repository: new JobRepository(worker.db),
  definitions: createJobDefinitions(worker.db, { priceSources, ai, journalKeys: config.journalKeys }),
  createDispatcher: createLocalDispatcher,
});
const server = createApp({
  config,
  auth,
  authenticate: createAuthenticator({ auth, db: database.db, ownerEmail: config.auth.ownerEmail }),
  getSignInOptions: createSignInOptions(config.auth, database.db),
  createUserServices: createUserServices(database.forUser, { priceProviders: priceSources.map(({ provider, callsPerDay }) => ({ name: provider.name, callsPerDay })), jobs, journalKeys: config.journalKeys, ai, vapid: config.vapid }),
  checkReadiness: () => pingDatabase(database.db),
}).listen(Number(process.env.TEST_API_PORT), "127.0.0.1", (error) => {
  if (error !== undefined) throw error;
  const address = server.address();
  if (address !== null && typeof address !== "string") process.send?.({ port: address.port });
});

process.once("disconnect", () => process.exit());

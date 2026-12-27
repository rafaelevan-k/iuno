import {
  createOpenApiDocument,
  PROBLEM_CODES,
  type ApiMetadata,
  type HealthResponse,
  type ReadinessResponse,
} from "@iuno/contracts";
import { json, Router } from "express";

import type { GetSignInOptions } from "../../auth/sign-in-options.js";
import { ApiError } from "../../http/errors.js";
import type { EventStreamOptions } from "../../http/event-stream.js";
import type { RateLimits } from "../../http/rate-limits.js";
import {
  identifyUser,
  requireSession,
  requireTrustedOrigin,
  type Authenticate,
} from "../../http/session.js";
import { provideUserServices, type CreateUserServices } from "../../http/user-services.js";
import { createAiRouter } from "./ai.js";
import { createAssistantRouter } from "./assistant.js";
import { createBehaviorRouter } from "./behavior.js";
import { createCorporateActionRouter } from "./corporate-actions.js";
import { createDataSourceRouter } from "./data-sources.js";
import { createGoalRouter } from "./goals.js";
import { createHealthRouter } from "./health.js";
import { createImportRouter, IMPORT_PREVIEW_BODY_LIMIT, IMPORT_PREVIEW_PATH } from "./imports.js";
import { createInstrumentRouter } from "./instruments.js";
import { createJournalRouter } from "./journal.js";
import { createOutcomeReviewRouter } from "./outcome-reviews.js";
import { createPushRouter } from "./push.js";
import { createSyncRouter, SYNC_BATCH_BODY_LIMIT, SYNC_BATCH_PATH } from "./sync.js";
import { createPortfolioRouter } from "./portfolio.js";
import { createPreferencesRouter } from "./preferences.js";
import { createAccountRouter } from "./account.js";
import { createPrivacyRouter } from "./privacy.js";
import { createPriceRouter, PRICE_IMPORT_PATHS } from "./prices.js";
import { createProductEventRouter } from "./product-events.js";
import { createProfileRouter } from "./profile.js";
import { createRecommendationRouter } from "./recommendations.js";
import { createScenarioRouter } from "./scenarios.js";
import { createWatchlistRouter } from "./watchlist.js";

const READINESS_TIMEOUT_MS = 2_000;

/** Rejects when a dependency that requests rely on is unusable. */
export type ReadinessCheck = () => Promise<void>;

async function withTimeout(work: Promise<void>, milliseconds: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out")), milliseconds);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export type V1RouterOptions = {
  limits: RateLimits;
  trustedOrigins: readonly string[];
  authenticate?: Authenticate | undefined;
  getSignInOptions?: GetSignInOptions | undefined;
  createUserServices?: CreateUserServices | undefined;
  checkReadiness?: ReadinessCheck | undefined;
  eventStream?: Partial<EventStreamOptions> | undefined;
  /** The commit that runs. */
  release?: string | undefined;
};

export function createV1Router({
  limits,
  trustedOrigins,
  authenticate,
  getSignInOptions,
  createUserServices,
  checkReadiness,
  eventStream,
  release,
}: V1RouterOptions) {
  const v1Router = Router();

  v1Router.get("/", limits.read, (_request, response) => {
    const body: ApiMetadata = {
      name: "Iuno Investment Assistant API",
      apiVersion: "v1",
      status: "available",
    };

    response.status(200).json(body);
  });

  v1Router.get("/health", (_request, response) => {
    const body: HealthResponse = {
      status: "ok",
      service: "iuno-api",
      apiVersion: "v1",
      timestamp: new Date().toISOString(),
    };

    if (release !== undefined) response.set("X-Iuno-Release", release);
    response.status(200).json(body);
  });

  v1Router.get("/ready", limits.read, async (_request, response) => {
    try {
      if (checkReadiness === undefined) throw new Error("Not configured");
      await withTimeout(checkReadiness(), READINESS_TIMEOUT_MS);
    } catch {
      // The cause can name internal hosts, so the client only learns the state.
      throw new ApiError(
        PROBLEM_CODES.serviceUnavailable,
        "The database is not reachable.",
      );
    }

    const body: ReadinessResponse = {
      status: "ready",
      service: "iuno-api",
      apiVersion: "v1",
      timestamp: new Date().toISOString(),
    };
    response.status(200).set("Cache-Control", "no-store").json(body);
  });

  v1Router.get("/sign-in-options", limits.read, async (_request, response) => {
    if (getSignInOptions === undefined) {
      throw new ApiError(PROBLEM_CODES.serviceUnavailable, "Sign-in is not configured for this process.");
    }
    response.status(200).set("Cache-Control", "no-store").json(await getSignInOptions());
  });

  // Everything below needs a session, including routes that do not exist.
  v1Router.use(
    identifyUser(authenticate),
    limits.data,
    requireSession,
    requireTrustedOrigin(trustedOrigins),
    provideUserServices(createUserServices),
  );
  // The first one that reads a body wins. Nothing of ours is compressed.
  v1Router.use([IMPORT_PREVIEW_PATH, ...PRICE_IMPORT_PATHS], json({ limit: IMPORT_PREVIEW_BODY_LIMIT, inflate: false }));
  v1Router.use(SYNC_BATCH_PATH, json({ limit: SYNC_BATCH_BODY_LIMIT, inflate: false }));
  v1Router.use(json({ limit: "1mb", inflate: false }));

  v1Router.get("/openapi.json", (_request, response) => {
    response
      .status(200)
      .type("application/vnd.oai.openapi+json")
      .json(createOpenApiDocument());
  });

  v1Router.use(createPortfolioRouter());
  v1Router.use(createPriceRouter());
  v1Router.use(createImportRouter());
  v1Router.use(createInstrumentRouter());
  v1Router.use(createCorporateActionRouter());
  v1Router.use(createDataSourceRouter());
  v1Router.use(createHealthRouter());
  v1Router.use(createWatchlistRouter());
  v1Router.use(createPushRouter());
  v1Router.use(createProfileRouter());
  v1Router.use(createGoalRouter());
  v1Router.use(createScenarioRouter());
  v1Router.use(createRecommendationRouter({ limitAi: limits.ai, eventStream }));
  v1Router.use(createAssistantRouter({ limitAi: limits.ai, eventStream }));
  v1Router.use(createAiRouter());
  v1Router.use(createJournalRouter());
  v1Router.use(createBehaviorRouter());
  v1Router.use(createOutcomeReviewRouter());
  v1Router.use(createSyncRouter());
  v1Router.use(createPreferencesRouter());
  v1Router.use(createPrivacyRouter());
  v1Router.use(createAccountRouter());
  v1Router.use(createProductEventRouter());

  return v1Router;
}

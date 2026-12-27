import { describeAiProvider } from "@iuno/ai";
import { PROBLEM_CODES } from "@iuno/contracts";
import {
  AccountDeletionRepository,
  BehaviorSignalRepository,
  ConsentRepository,
  CorporateActionRepository,
  DataExportRepository,
  DataFetchRepository,
  DecisionRepository,
  FinancialProfileRepository,
  GoalRepository,
  IdempotencyRepository,
  ImportRepository,
  IndicatorRepository,
  InstrumentRepository,
  JournalRepository,
  MetricRepository,
  NotificationRepository,
  NotificationSettingsRepository,
  OnboardingRepository,
  PortfolioRepository,
  PriceRepository,
  ProductEventRepository,
  PushSubscriptionRepository,
  RecommendationRepository,
  RiskAssessmentRepository,
  UserSettingsRepository,
  WatchlistRepository,
  type IunoDatabase,
} from "@iuno/db";
import { DEFAULT_PRICE_MAX_AGE_DAYS, type PriceMaxAge } from "@iuno/domain/prices";
import type { JournalKey, VapidConfig } from "@iuno/config";
import { reportError } from "@iuno/telemetry/node";
import type { RequestHandler, Response } from "express";

import { AiModelService, type AiModelOperations } from "../ai/models.js";
import { chooseModels, createAiRuntime, type AiRuntime } from "../ai/runtime.js";
import { AiUsageService, type AiUsageOperations } from "../ai/usage.js";
import { AssistantCipher } from "../assistant/cipher.js";
import { AssistantService, type AssistantOperations } from "../assistant/service.js";
import { BehaviorService, type BehaviorOperations } from "../behavior/service.js";
import { DataSourceService, type DataSourceOperations } from "../data-sources/service.js";
import { ExportCipher } from "../exports/cipher.js";
import { DataExportService, type DataExportOperations } from "../exports/service.js";
import { IndicatorService, type IndicatorOperations } from "../data-sources/indicators.js";
import { PriceService, type PriceOperations } from "../prices/service.js";
import { ContributionService, type ContributionOperations } from "../portfolio/contributions.js";
import { PerformanceService, type PerformanceOperations } from "../portfolio/performance.js";
import { PortfolioService, type PortfolioOperations } from "../portfolio/service.js";
import {
  FinancialBaselineService,
  type FinancialBaselineOperations,
} from "../profile/financial-baselines.js";
import {
  RiskAssessmentService,
  type RiskAssessmentOperations,
} from "../profile/risk-assessments.js";
import { AccountDeletionService, type AccountDeletionOperations } from "../profile/account-deletion.js";
import { ConsentService, type ConsentOperations } from "../profile/consents.js";
import { OnboardingService, type OnboardingOperations } from "../profile/onboarding.js";
import { SettingsService, type SettingsOperations } from "../profile/settings.js";
import { GoalService, type GoalOperations } from "../goals/service.js";
import { DataHealthService, type AskedSource, type DataHealthOperations } from "../health/data-health.js";
import { SystemHealthService, type SystemHealthOperations } from "../health/system-health.js";
import { ImportService, type ImportOperations } from "../imports/service.js";
import { JournalCipher } from "../journal/cipher.js";
import { JournalService, type JournalOperations } from "../journal/service.js";
import { NotificationSettingsService, type NotificationSettingsOperations } from "../push/settings.js";
import { PushSubscriptionService, type PushSubscriptionOperations } from "../push/subscriptions.js";
import { DecisionService, type DecisionOperations } from "../recommendations/decisions.js";
import { RecommendationService, type RecommendationOperations } from "../recommendations/service.js";
import { ReviewCipher } from "../reviews/cipher.js";
import { OutcomeReviewService, type OutcomeReviewOperations } from "../reviews/service.js";
import { ScenarioService, type ScenarioOperations } from "../scenarios/service.js";
import { SyncCipher } from "../sync/cipher.js";
import { SyncService, type SyncOperations } from "../sync/service.js";
import { CorporateActionService, type CorporateActionOperations } from "../instruments/corporate-actions.js";
import { ComparisonService, type ComparisonOperations } from "../instruments/comparison.js";
import { MetricService, type MetricOperations } from "../instruments/metrics.js";
import { InstrumentService, type InstrumentOperations } from "../instruments/service.js";
import { CALCULATE_METRICS, CHECK_ALERTS, DETECT_BEHAVIOR } from "../jobs/definitions.js";
import type { FailedJobs, JobQueue } from "../jobs/jobs.js";
import { checkEveryAlert } from "../watchlist/alerts.js";
import { NotificationService, type NotificationOperations } from "../watchlist/notifications.js";
import { WatchlistService, type WatchlistOperations } from "../watchlist/service.js";
import { ApiError } from "./errors.js";
import type { IdempotencyStore } from "./idempotency.js";
import { getSignedInUser } from "./session.js";

/** Everything here can only reach the data of one user. */
export type UserServices = {
  portfolio: PortfolioOperations;
  performance: PerformanceOperations;
  contributions: ContributionOperations;
  imports: ImportOperations;
  instruments: InstrumentOperations;
  metrics: MetricOperations;
  comparison: ComparisonOperations;
  corporateActions: CorporateActionOperations;
  prices: PriceOperations;
  dataSources: DataSourceOperations;
  dataHealth: DataHealthOperations;
  systemHealth: SystemHealthOperations;
  indicators: IndicatorOperations;
  watchlist: WatchlistOperations;
  notifications: NotificationOperations;
  notificationSettings: NotificationSettingsOperations;
  pushSubscriptions: PushSubscriptionOperations;
  financialBaselines: FinancialBaselineOperations;
  riskAssessments: RiskAssessmentOperations;
  goals: GoalOperations;
  scenarios: ScenarioOperations;
  recommendations: RecommendationOperations;
  decisions: DecisionOperations;
  journal: JournalOperations;
  behavior: BehaviorOperations;
  outcomeReviews: OutcomeReviewOperations;
  sync: SyncOperations;
  consents: ConsentOperations;
  assistant: AssistantOperations;
  aiModels: AiModelOperations;
  aiUsage: AiUsageOperations;
  settings: SettingsOperations;
  onboarding: OnboardingOperations;
  dataExports: DataExportOperations;
  accountDeletion: AccountDeletionOperations;
  productEvents: Pick<ProductEventRepository, "add">;
  idempotencyStore: IdempotencyStore;
};

export type CreateUserServices = (userId: string) => UserServices;

export type UserServiceOptions = {
  /** Days after which a price is stale; what is left out keeps its default. */
  priceMaxAgeDays?: Partial<PriceMaxAge> | undefined;
  /** The sources that are asked automatically. */
  priceProviders?: readonly AskedSource[] | undefined;
  /** Does the work that nobody has to wait for. What failed can only be started again by one that knows how. */
  jobs?: (JobQueue & Partial<FailedJobs>) | undefined;
  /** The journal and the assistant are not available without them. */
  journalKeys?: readonly JournalKey[] | undefined;
  /** The default model without it, which nobody can ask anything. */
  ai?: AiRuntime | undefined;
  /** No browser can subscribe without it. */
  vapid?: Pick<VapidConfig, "publicKey"> | undefined;
};

/** Changes in the same period are looked at together, once it is over: a device that was offline sends many in a row. */
const LOOK_TOGETHER_MS = 10_000;
/** The clock of the database may be behind, and what starts too early misses the last change. */
const CLOCK_MARGIN_MS = 1_000;

/** The same service, which has `follow` done after each of these changes. */
function withFollowUp<Service extends object>(service: Service, changes: readonly (keyof Service)[], follow: () => Promise<void>): Service {
  const followed = Object.create(service) as Service;
  for (const name of changes) {
    const change = service[name] as (...given: unknown[]) => Promise<unknown>;
    Object.defineProperty(followed, name, {
      value: async (...given: unknown[]) => {
        const result = await change.apply(service, given);
        await follow();
        return result;
      },
    });
  }
  return followed;
}

/** `databaseOf` gives the handle that reaches no more than what is of one user, and what everybody shares. */
export function createUserServices(databaseOf: (userId: string) => IunoDatabase, { priceMaxAgeDays, priceProviders = [], jobs, journalKeys, ai = createAiRuntime(), vapid }: UserServiceOptions = {}): CreateUserServices {
  const maxAge: PriceMaxAge = { ...DEFAULT_PRICE_MAX_AGE_DAYS, ...priceMaxAgeDays };
  const ciphers = journalKeys && { assistant: new AssistantCipher(journalKeys), journal: new JournalCipher(journalKeys), review: new ReviewCipher(journalKeys), sync: new SyncCipher(journalKeys), export: new ExportCipher(journalKeys) };
  const updateAfterPrices = async (db: IunoDatabase, { traceId, instrumentIds }: { traceId: string; instrumentIds: string[] }) => {
    try {
      // At once for whoever changed the prices. This handle does not see the others, who can wait for the job.
      await checkEveryAlert(db, { traceId, maxAge });
      await jobs?.enqueue({ type: CHECK_ALERTS });
    } catch (error) {
      // The prices are stored; the next check, at the latest tomorrow, makes up for this one.
      reportError("alerts_not_checked", error);
    }
    try {
      await jobs?.enqueue({ type: CALCULATE_METRICS, payload: { instrumentIds } });
    } catch (error) {
      reportError("metrics_not_scheduled", error);
    }
  };
  const detectBehavior = async (userId: string) => {
    try {
      const now = Date.now();
      const period = Math.floor(now / LOOK_TOGETHER_MS);
      await jobs?.enqueue({ type: DETECT_BEHAVIOR, userId, dedupeKey: `${userId} ${period}`, delayMs: (period + 1) * LOOK_TOGETHER_MS - now + CLOCK_MARGIN_MS });
    } catch (error) {
      // The change itself is stored; the next detection, at the latest tomorrow, makes up for this one.
      reportError("signals_not_scheduled", error);
    }
  };
  return (userId) => {
    const db = databaseOf(userId);
    const dataSources = new DataSourceService(db, new PriceRepository(db, userId), new DataFetchRepository(db), maxAge, priceProviders.map(({ name }) => name));
    const indicators = new IndicatorService(new IndicatorRepository(db, userId));
    const aiUsage = new AiUsageService(db, userId, ai);
    const signals = new BehaviorSignalRepository(db, userId);
    /** For everything that signals are found in, or that decides whether they count. */
    const andDetect = <Service extends object>(service: Service, ...changes: (keyof Service)[]) => withFollowUp(service, changes, () => detectBehavior(userId));
    const settings = new SettingsService(new UserSettingsRepository(db, userId), { consents: new ConsentRepository(db, userId), ai });
    const riskAssessments = new RiskAssessmentService(new RiskAssessmentRepository(db, userId), new FinancialProfileRepository(db, userId));
    const onboarding = new OnboardingService({
      onboarding: new OnboardingRepository(db, userId),
      consents: new ConsentRepository(db, userId),
      financialProfiles: new FinancialProfileRepository(db, userId),
      riskAssessments: new RiskAssessmentRepository(db, userId),
      goals: new GoalRepository(db, userId),
      portfolio: new PortfolioRepository(db, userId),
    });
    return {
      portfolio: andDetect(new PortfolioService(new PortfolioRepository(db, userId), maxAge), "createTransaction", "replaceTransaction", "voidTransaction"),
      performance: new PerformanceService(new PortfolioRepository(db, userId), new PriceRepository(db, userId), maxAge),
      contributions: new ContributionService(new PortfolioRepository(db, userId)),
      imports: andDetect(new ImportService(new ImportRepository(db, userId), new PortfolioRepository(db, userId)), "commit", "rollBack"),
      instruments: new InstrumentService(new InstrumentRepository(db, userId), maxAge),
      metrics: new MetricService(new MetricRepository(db)),
      comparison: new ComparisonService(new InstrumentRepository(db, userId), new MetricService(new MetricRepository(db)), maxAge),
      corporateActions: new CorporateActionService(new CorporateActionRepository(db, userId)),
      prices: new PriceService(new PriceRepository(db, userId), (changed) => updateAfterPrices(db, changed)),
      dataSources,
      indicators,
      dataHealth: new DataHealthService(db, userId, { dataSources, indicators, priceMaxAge: maxAge, priceProviders, jobs }),
      systemHealth: new SystemHealthService(db, userId, { dataSources, aiUsage, jobs, hasJournalKeys: ciphers !== undefined, hasPushKey: vapid !== undefined }),
      watchlist: new WatchlistService(new WatchlistRepository(db, userId), new InstrumentRepository(db, userId), maxAge),
      notifications: new NotificationService(new NotificationRepository(db, userId)),
      notificationSettings: new NotificationSettingsService(new NotificationSettingsRepository(db, userId)),
      pushSubscriptions: new PushSubscriptionService(new PushSubscriptionRepository(db, userId), vapid?.publicKey),
      financialBaselines: andDetect(new FinancialBaselineService(new FinancialProfileRepository(db, userId)), "create"),
      riskAssessments: andDetect(riskAssessments, "create"),
      goals: new GoalService(
        new GoalRepository(db, userId),
        new RiskAssessmentRepository(db, userId),
      ),
      scenarios: new ScenarioService({
        ledger: new PortfolioRepository(db, userId),
        goals: new GoalRepository(db, userId),
        financialProfiles: new FinancialProfileRepository(db, userId),
        settings,
        priceMaxAge: maxAge,
      }),
      consents: new ConsentService(new ConsentRepository(db, userId), async () => describeAiProvider(chooseModels(ai, await settings.get()).main.provider)),
      assistant: new AssistantService(db, userId, { ai, priceMaxAge: maxAge, ciphers, jobs }),
      aiModels: new AiModelService(db, userId, ai),
      aiUsage,
      settings: andDetect(settings, "replace"),
      onboarding,
      recommendations: new RecommendationService({
        userId,
        recommendations: new RecommendationRepository(db, userId),
        onboarding,
        riskAssessments,
        profiles: new FinancialProfileRepository(db, userId),
        assessments: new RiskAssessmentRepository(db, userId),
        goals: new GoalRepository(db, userId),
        settings: new UserSettingsRepository(db, userId),
        signals,
        jobs,
      }),
      decisions: andDetect(new DecisionService(new DecisionRepository(db, userId), { signals, settings: new UserSettingsRepository(db, userId) }), "record"),
      journal: andDetect(new JournalService(new JournalRepository(db, userId), ciphers?.journal), "create", "replace", "remove", "restore"),
      behavior: andDetect(new BehaviorService({ signals, settings: new UserSettingsRepository(db, userId), instruments: new InstrumentRepository(db, userId) }), "confirm", "correct", "dismiss", "remove"),
      outcomeReviews: new OutcomeReviewService(db, userId, ciphers),
      sync: andDetect(new SyncService(db, userId, { priceMaxAge: maxAge, ciphers }), "apply", "resolve"),
      accountDeletion: new AccountDeletionService(new AccountDeletionRepository(db, userId)),
      dataExports: new DataExportService(new DataExportRepository(db, userId), ciphers?.export, jobs),
      productEvents: new ProductEventRepository(db, userId),
      idempotencyStore: new IdempotencyRepository(db, userId),
    };
  };
}

/** Routes get their services here, so none can choose another user. */
export function provideUserServices(create?: CreateUserServices): RequestHandler {
  return (_request, response, next) => {
    if (create === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable);
    response.locals.userServices = create(getSignedInUser(response).id);
    next();
  };
}

export function getUserServices(response: Response): UserServices {
  return response.locals.userServices as UserServices;
}

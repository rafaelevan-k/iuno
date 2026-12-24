import { ConsentRepository, FinancialProfileRepository, GoalRepository, InstrumentRepository, JournalRepository, MetricRepository, PortfolioRepository, RiskAssessmentRepository, UserSettingsRepository, type IunoDatabase, type JournalEntryDetailRow } from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { isAiProcessingAllowed } from "@iuno/domain/profile";

import { GoalService, type GoalOperations } from "../goals/service.js";
import { ComparisonService, type ComparisonOperations } from "../instruments/comparison.js";
import { MetricService, type MetricOperations } from "../instruments/metrics.js";
import { toInstrument } from "../instruments/service.js";
import type { JournalCipher } from "../journal/cipher.js";
import { PortfolioService, type PortfolioOperations } from "../portfolio/service.js";
import { listLatestConsents } from "../profile/consents.js";
import { FinancialBaselineService, type FinancialBaselineOperations } from "../profile/financial-baselines.js";
import { RiskAssessmentService, type RiskAssessmentOperations } from "../profile/risk-assessments.js";
import { readSettings } from "../profile/settings.js";
import { ScenarioService, type ScenarioOperations } from "../scenarios/service.js";
import type { Instrument, Settings } from "@iuno/contracts";

export type ReadableEntry = Readonly<{ id: string; instrumentId: string | null; writtenAt: Date; reviewAt: Date | null; thesis: string; expectation: string | null }>;

/**
 * Everything that an answer can be based on. All of it only reads, so nothing
 * that a question or a model says can change anything.
 */
export type AssistantSources = Readonly<{
  portfolio: Pick<PortfolioOperations, "getSummary">;
  goals: Pick<GoalOperations, "list">;
  finances: Pick<FinancialBaselineOperations, "getCurrent">;
  risk: Pick<RiskAssessmentOperations, "getCurrent">;
  settings: { get(): Promise<Settings> };
  scenarios: ScenarioOperations;
  comparison: ComparisonOperations;
  metrics: Pick<MetricOperations, "get">;
  /** Everything in the catalog, also what the user does not own. */
  catalog: { list(): Promise<Instrument[]> };
  journal: {
    hasEntries(instrumentId?: string): Promise<boolean>;
    /** The newest of those that their owner lets AI read, without their emotion. */
    listAllowed(options: { instrumentId?: string | undefined; limit: number }): Promise<ReadableEntry[]>;
    /** Whether this provider may get any at all. */
    mayBeSentTo(provider: string): Promise<boolean>;
  };
}>;

export function createAssistantSources(db: IunoDatabase, userId: string, { priceMaxAge, journalCipher }: { priceMaxAge: PriceMaxAge; journalCipher: JournalCipher }): AssistantSources {
  const ledger = new PortfolioRepository(db, userId);
  const goals = new GoalRepository(db, userId);
  const profiles = new FinancialProfileRepository(db, userId);
  const catalog = new InstrumentRepository(db, userId);
  const journal = new JournalRepository(db, userId);
  const metrics = new MetricService(new MetricRepository(db));
  const settings = { get: () => readSettings(new UserSettingsRepository(db, userId)) };
  const toReadable = (row: JournalEntryDetailRow): ReadableEntry => {
    const { thesis, expectation } = journalCipher.open(row);
    return { id: row.id, instrumentId: row.instrumentId, writtenAt: row.createdAt, reviewAt: row.reviewAt, thesis, expectation };
  };
  return {
    portfolio: new PortfolioService(ledger, priceMaxAge),
    goals: new GoalService(goals, new RiskAssessmentRepository(db, userId)),
    finances: new FinancialBaselineService(profiles),
    risk: new RiskAssessmentService(new RiskAssessmentRepository(db, userId), profiles),
    settings,
    scenarios: new ScenarioService({ ledger, goals, financialProfiles: profiles, settings, priceMaxAge }),
    comparison: new ComparisonService(catalog, metrics, priceMaxAge),
    metrics,
    catalog: { list: async () => (await catalog.listCandidates({})).map((row) => toInstrument(row, priceMaxAge)) },
    journal: {
      hasEntries: async (instrumentId) => (await journal.list({ instrumentId, limit: 1 })).length > 0,
      listAllowed: async ({ instrumentId, limit }) => (await journal.list({ instrumentId, aiAllowed: true, limit })).map(toReadable),
      mayBeSentTo: async (provider) => isAiProcessingAllowed(await listLatestConsents(new ConsentRepository(db, userId)), { provider, includesJournal: true }),
    },
  };
}

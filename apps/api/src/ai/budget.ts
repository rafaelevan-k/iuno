import { costOf, hasPrices, largestCostOf, type AiModel, type AiUsage as TokenUsage, type PricedModel } from "@iuno/ai";
import type { AiModelChoice, AiObstacle } from "@iuno/contracts";
import { AiUsageRepository, ConsentRepository, UserSettingsRepository, type AiMonth, type AiSubject, type IunoDatabase } from "@iuno/db";
import { DEFAULT_SETTINGS, isAiProcessingAllowed } from "@iuno/domain/profile";

import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { listLatestConsents } from "../profile/consents.js";
import { modelObstacle, type AiRuntime, type ChosenModels } from "./runtime.js";

/** The first answer, and one more when that one was not right or did not come. */
export const MAX_REQUESTS_PER_ANSWER = 2;

/** What requests to a model are for. */
export type AiPurpose = AiSubject["purpose"];
const usageOf = (inputTokens: number, outputTokens: number): TokenUsage => ({ inputTokens, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens, reasoningTokens: 0 });
/** A guess until there is something to go by: a decision with one or two purchases, and a question about a portfolio of ten. */
const TYPICAL_USAGE: Readonly<Record<AiPurpose, TokenUsage>> = { recommendation: usageOf(9_000, 3_000), assistant: usageOf(7_000, 2_000) };

const guessCost = (purpose: AiPurpose, model: PricedModel, idrPerUsd: string) => costOf(model, TYPICAL_USAGE[purpose], idrPerUsd).idr;
export const guessRecommendationCost = (model: PricedModel, idrPerUsd: string) => guessCost("recommendation", model, idrPerUsd);
/** What has to be left of a budget before something else can be asked for. */
export const typicalReservation = (model: PricedModel, idrPerUsd: string) => largestCostOf(model, TYPICAL_USAGE.recommendation.inputTokens, idrPerUsd).idr;

/** The second request can go to the same model, or to the backup. */
function largestAnswerCost(main: PricedModel, backup: ChosenModels["backup"], idrPerUsd: string): string {
  const largest = (model: PricedModel) => moneyToMinor(largestCostOf(model, model.limits.inputTokens, idrPerUsd).idr);
  const [first, other] = [largest(main), backup !== null && hasPrices(backup) ? largest(backup) : 0n];
  return moneyFromMinor(first * BigInt(MAX_REQUESTS_PER_ANSWER - 1) + (first > other ? first : other));
}

/** Enough to even out one that had to be asked twice, and few enough to follow a change of prompt. */
const RECENT_ANSWERS = 10;
export const canonicalMoney = (amount: string) => moneyFromMinor(moneyToMinor(amount));

/** Rounded up to a whole rupiah: it is an estimate, and must not look like more than that. */
function averageOf(amounts: readonly string[]): string {
  const [total, count] = [amounts.reduce((sum, amount) => sum + moneyToMinor(amount), 0n), BigInt(amounts.length) * 100n];
  return String((total + count - 1n) / count);
}

/** What one answer costs. Null while nobody wrote down what the model costs. */
export async function estimateCost(purpose: AiPurpose, { main, backup }: ChosenModels, { idrPerUsd }: Pick<AiRuntime, "idrPerUsd">, usage: Pick<AiUsageRepository, "listCosts">): Promise<{ typical: string; isMeasured: boolean; maximum: string } | null> {
  if (!hasPrices(main)) return null;
  const recent = await usage.listCosts({ purpose, provider: main.provider, model: main.id, limit: RECENT_ANSWERS });
  return {
    typical: recent.length === 0 ? canonicalMoney(guessCost(purpose, main, idrPerUsd)) : averageOf(recent),
    isMeasured: recent.length > 0,
    maximum: largestAnswerCost(main, backup, idrPerUsd),
  };
}

/** What a user allows, and what is left of the budget that all providers share. */
export type AiPermissions = Readonly<{
  settings: Readonly<{ aiEnabled: boolean; monthlyAiBudget: string; aiModel: AiModelChoice | null; aiBackupModel: AiModelChoice | null }>;
  consents: Awaited<ReturnType<typeof listLatestConsents>>;
  month: AiMonth;
}>;

/** Reads everything anew each time, since a consent or a setting can change at any moment. */
export async function readPermissions(db: IunoDatabase, userId: string): Promise<AiPermissions> {
  // One after the other: inside a transaction there is only one connection.
  const settings = await new UserSettingsRepository(db, userId).get() ?? DEFAULT_SETTINGS;
  const consents = await listLatestConsents(new ConsentRepository(db, userId));
  const month = await new AiUsageRepository(db, userId).sumThisMonth();
  return { settings, consents, month };
}

/**
 * Whether a model may be asked for this user, for at most what `reserve` says.
 * The first thing in the way is the one that is named.
 */
export function findObstacle(
  runtime: AiRuntime, { settings, consents, month }: AiPermissions, model: AiModel, reserve: (model: PricedModel) => string,
  { includesJournal = false }: Readonly<{ includesJournal?: boolean }> = {},
): AiObstacle | null {
  const obstacle = modelObstacle(runtime, model);
  if (obstacle !== null) return obstacle;
  if (!hasPrices(model)) return "no_price";
  if (!settings.aiEnabled) return "turned_off";
  if (!isAiProcessingAllowed(consents, { provider: model.provider, includesJournal })) return "no_consent";
  return moneyToMinor(month.used) + moneyToMinor(reserve(model)) > moneyToMinor(settings.monthlyAiBudget) ? "budget_used_up" : null;
}

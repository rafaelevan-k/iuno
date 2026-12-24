import { costOf, hasPrices, largestCostOf, type AiModel, type AiUsage as TokenUsage, type PricedModel } from "@iuno/ai";
import type { AiModelChoice, AiObstacle } from "@iuno/contracts";
import { AiUsageRepository, ConsentRepository, UserSettingsRepository, type AiMonth, type IunoDatabase } from "@iuno/db";
import { DEFAULT_SETTINGS, isAiProcessingAllowed } from "@iuno/domain/profile";

import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { listLatestConsents } from "../profile/consents.js";
import { modelObstacle, type AiRuntime, type ChosenModels } from "./runtime.js";

/** The first answer, and one more when that one was not right or did not come. */
export const MAX_REQUESTS_PER_RECOMMENDATION = 2;

/** A guess for a decision with one or two purchases, until there is something to go by. */
const TYPICAL_USAGE: TokenUsage = { inputTokens: 9_000, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 3_000, reasoningTokens: 0 };

export const guessRecommendationCost = (model: PricedModel, idrPerUsd: string) => costOf(model, TYPICAL_USAGE, idrPerUsd).idr;
/** What has to be left of a budget before another recommendation can be asked for. */
export const typicalReservation = (model: PricedModel, idrPerUsd: string) => largestCostOf(model, TYPICAL_USAGE.inputTokens, idrPerUsd).idr;

/** The second request can go to the same model, or to the backup. */
export function largestRecommendationCost(main: PricedModel, backup: ChosenModels["backup"], idrPerUsd: string): string {
  const largest = (model: PricedModel) => moneyToMinor(largestCostOf(model, model.limits.inputTokens, idrPerUsd).idr);
  const [first, other] = [largest(main), backup !== null && hasPrices(backup) ? largest(backup) : 0n];
  return moneyFromMinor(first * BigInt(MAX_REQUESTS_PER_RECOMMENDATION - 1) + (first > other ? first : other));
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
export function findObstacle(runtime: AiRuntime, { settings, consents, month }: AiPermissions, model: AiModel, reserve: (model: PricedModel) => string): AiObstacle | null {
  const obstacle = modelObstacle(runtime, model);
  if (obstacle !== null) return obstacle;
  if (!hasPrices(model)) return "no_price";
  if (!settings.aiEnabled) return "turned_off";
  if (!isAiProcessingAllowed(consents, { provider: model.provider, includesJournal: false })) return "no_consent";
  return moneyToMinor(month.used) + moneyToMinor(reserve(model)) > moneyToMinor(settings.monthlyAiBudget) ? "budget_used_up" : null;
}

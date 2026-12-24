import type { AiModel, AiUsage as TokenUsage } from "@iuno/ai";
import { costOf, largestCostOf } from "@iuno/ai";
import type { AiObstacle } from "@iuno/contracts";
import { AiUsageRepository, ConsentRepository, UserSettingsRepository, type AiMonth, type IunoDatabase } from "@iuno/db";
import { DEFAULT_SETTINGS, isAiProcessingAllowed } from "@iuno/domain/profile";

import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { listLatestConsents } from "../profile/consents.js";
import type { AiRuntime } from "./runtime.js";

/** The first answer, and one more when that one was not right. */
export const MAX_REQUESTS_PER_RECOMMENDATION = 2;

/** A guess for a decision with one or two purchases, until there is something to go by. */
const TYPICAL_USAGE: TokenUsage = { inputTokens: 9_000, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 3_000, reasoningTokens: 0 };

type Pricing = Pick<AiRuntime, "model" | "idrPerUsd">;
export const guessRecommendationCost = ({ model, idrPerUsd }: Pricing) => costOf(model, TYPICAL_USAGE, idrPerUsd).idr;
/** What has to be left of a budget before another recommendation can be asked for. */
export const typicalReservation = ({ model, idrPerUsd }: Pricing) => largestCostOf(model, TYPICAL_USAGE.inputTokens, idrPerUsd).idr;
export const largestRecommendationCost = ({ model, idrPerUsd }: { model: AiModel; idrPerUsd: string }) =>
  moneyFromMinor(moneyToMinor(largestCostOf(model, model.limits.inputTokens, idrPerUsd).idr) * BigInt(MAX_REQUESTS_PER_RECOMMENDATION));

export type AiStanding = Readonly<{ obstacle: AiObstacle | null; limit: string; month: AiMonth }>;

/**
 * Whether a model may be asked for this user, for at most `reservedCost`. Reads
 * everything anew each time, since a consent or a setting can change at any
 * moment. The first thing in the way is the one that is named.
 */
export async function findStanding(db: IunoDatabase, userId: string, { provider, model }: Pick<AiRuntime, "provider" | "model">, reservedCost: string): Promise<AiStanding> {
  // One after the other: inside a transaction there is only one connection.
  const settings = await new UserSettingsRepository(db, userId).get() ?? DEFAULT_SETTINGS;
  const consents = await listLatestConsents(new ConsentRepository(db, userId));
  const month = await new AiUsageRepository(db, userId).sumThisMonth();
  const obstacle = provider === null ? "not_configured"
    : !settings.aiEnabled ? "turned_off"
      : !isAiProcessingAllowed(consents, { provider: model.provider, includesJournal: false }) ? "no_consent"
        : moneyToMinor(month.used) + moneyToMinor(reservedCost) > moneyToMinor(settings.monthlyAiBudget) ? "budget_used_up"
          : null;
  return { obstacle, limit: settings.monthlyAiBudget, month };
}

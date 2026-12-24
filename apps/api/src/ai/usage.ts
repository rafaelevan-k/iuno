import type { AiUsage } from "@iuno/contracts";
import { AiUsageRepository, type IunoDatabase } from "@iuno/db";

import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { findStanding, guessRecommendationCost, largestRecommendationCost, typicalReservation } from "./budget.js";
import { describeProvider, type AiRuntime } from "./runtime.js";

/** Enough to even out one that had to be asked twice, and few enough to follow a change of prompt. */
const RECENT_RECOMMENDATIONS = 10;

const canonical = (amount: string) => moneyFromMinor(moneyToMinor(amount));

/** Rounded up to a whole rupiah: it is an estimate, and must not look like more than that. */
function averageOf(amounts: readonly string[]): string {
  const [total, count] = [amounts.reduce((sum, amount) => sum + moneyToMinor(amount), 0n), BigInt(amounts.length) * 100n];
  return String((total + count - 1n) / count);
}

export class AiUsageService {
  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly runtime: AiRuntime,
  ) {}

  async get(): Promise<AiUsage> {
    const { model, idrPerUsd } = this.runtime;
    const usage = new AiUsageRepository(this.db, this.userId);
    const { obstacle, limit, month } = await findStanding(this.db, this.userId, this.runtime, typicalReservation(this.runtime));
    const recent = await usage.listRecommendationCosts({ provider: model.provider, model: model.id, limit: RECENT_RECOMMENDATIONS });
    const remaining = moneyToMinor(limit) - moneyToMinor(month.used);
    return {
      month: month.month,
      obstacle,
      model: { provider: describeProvider(model.provider), id: model.id, name: model.name },
      budget: { limit: canonical(limit), used: canonical(month.used), uncertain: canonical(month.uncertain), remaining: moneyFromMinor(remaining > 0n ? remaining : 0n) },
      estimate: {
        typical: recent.length === 0 ? guessRecommendationCost(this.runtime) : averageOf(recent),
        isMeasured: recent.length > 0,
        maximum: largestRecommendationCost(this.runtime),
      },
      idrPerUsd: canonical(idrPerUsd),
      byModel: (await usage.listModelsThisMonth()).map(({ provider, cost, ...counts }) => ({ provider: describeProvider(provider), ...counts, cost: canonical(cost) })),
    };
  }
}

export type AiUsageOperations = Pick<AiUsageService, "get">;

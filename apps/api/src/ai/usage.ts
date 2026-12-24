import type { AiUsage } from "@iuno/contracts";
import { AiUsageRepository, type IunoDatabase } from "@iuno/db";

import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { canonicalMoney, estimateCost, findObstacle, readPermissions, typicalReservation } from "./budget.js";
import { chooseModels, describeProvider, type AiRuntime } from "./runtime.js";

export class AiUsageService {
  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly runtime: AiRuntime,
  ) {}

  async get(): Promise<AiUsage> {
    const { idrPerUsd } = this.runtime;
    const usage = new AiUsageRepository(this.db, this.userId);
    const permissions = await readPermissions(this.db, this.userId);
    const { month, settings: { monthlyAiBudget: limit } } = permissions;
    const models = chooseModels(this.runtime, permissions.settings);
    const model = models.main;
    const remaining = moneyToMinor(limit) - moneyToMinor(month.used);
    return {
      month: month.month,
      obstacle: findObstacle(this.runtime, permissions, model, (priced) => typicalReservation(priced, idrPerUsd)),
      model: { provider: describeProvider(model.provider), id: model.id, name: model.name },
      budget: { limit: canonicalMoney(limit), used: canonicalMoney(month.used), uncertain: canonicalMoney(month.uncertain), remaining: moneyFromMinor(remaining > 0n ? remaining : 0n) },
      estimate: await estimateCost("recommendation", models, this.runtime, usage),
      idrPerUsd: canonicalMoney(idrPerUsd),
      byModel: (await usage.listModelsThisMonth()).map(({ provider, cost, ...counts }) => ({ provider: describeProvider(provider), ...counts, cost: canonicalMoney(cost) })),
    };
  }
}

export type AiUsageOperations = Pick<AiUsageService, "get">;

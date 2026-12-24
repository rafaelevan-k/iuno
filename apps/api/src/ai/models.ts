import { describeAiProvider, hasPrices } from "@iuno/ai";
import type { AiModelList } from "@iuno/contracts";
import type { IunoDatabase } from "@iuno/db";
import { isAiProcessingAllowed } from "@iuno/domain/profile";

import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { guessRecommendationCost, readPermissions } from "./budget.js";
import { chooseModels, modelObstacle, type AiRuntime } from "./runtime.js";

export class AiModelService {
  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly runtime: AiRuntime,
  ) {}

  /** Never says where a server is beyond its name, and never anything about a key but whether there is one. */
  async list(): Promise<AiModelList> {
    const { models, defaultModel, idrPerUsd } = this.runtime;
    const { settings, consents } = await readPermissions(this.db, this.userId);
    const { main, backup } = chooseModels(this.runtime, settings);
    return {
      items: models.map((model) => {
        const { provider, id, name, prices } = model;
        return {
          provider: describeAiProvider(provider),
          id, name,
          use: model === main ? "main" : model === backup ? "backup" : null,
          isDefault: model === defaultModel,
          obstacle: modelObstacle(this.runtime, model),
          hasConsent: isAiProcessingAllowed(consents, { provider, includesJournal: false }),
          prices: prices && { currency: prices.currency, input: prices.input, cachedInput: prices.cachedInput, output: prices.output, checkedOn: prices.checkedOn },
          typicalCost: hasPrices(model) ? moneyFromMinor(moneyToMinor(guessRecommendationCost(model, idrPerUsd))) : null,
          evaluation: this.runtime.evaluationOf(model),
        };
      }),
    };
  }
}

export type AiModelOperations = Pick<AiModelService, "list">;

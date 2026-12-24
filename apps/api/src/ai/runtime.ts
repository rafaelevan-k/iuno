import {
  AiConfigSchema, createAiProviders, describeAiProvider, evaluationOf, findModel, hasPrices,
  type AiConfig, type AiModel, type AiProvider, type AiProviderId,
} from "@iuno/ai";
import type { AiModelChoice, AiModelObstacle, AiProviderReference } from "@iuno/contracts";

/** The models that this server knows, and who can be asked. */
export type AiRuntime = Readonly<{
  models: readonly AiModel[];
  /** For whoever chose nothing. */
  defaultModel: AiModel;
  /** The ones with a key. Without any, no model is ever asked. */
  providers: ReadonlyMap<AiProviderId, AiProvider>;
  evaluationOf: (model: AiModel) => ReturnType<typeof evaluationOf>;
  /** What a dollar costs the user, in rupiah. */
  idrPerUsd: string;
}>;

export function createAiRuntime(config: AiConfig = AiConfigSchema.parse({})): AiRuntime {
  const { models, defaultModel, idrPerUsd } = config;
  return { models, defaultModel, idrPerUsd, providers: createAiProviders(config), evaluationOf: (model) => evaluationOf(model) };
}

/** Also names a provider that was used before and is no longer known. */
export function describeProvider(id: string): AiProviderReference {
  const { name } = describeAiProvider(id);
  return { id, name };
}

/** What keeps everybody on this server from a model. */
export function modelObstacle({ providers, evaluationOf: judge }: Pick<AiRuntime, "providers" | "evaluationOf">, model: AiModel): AiModelObstacle | null {
  if (!providers.has(model.provider)) return "not_configured";
  if (!hasPrices(model)) return "no_price";
  return judge(model).status === "passed" ? null : "not_evaluated";
}

type Choices = Readonly<{ aiModel: AiModelChoice | null; aiBackupModel: AiModelChoice | null }>;
export type ChosenModels = Readonly<{ main: AiModel; backup: AiModel | null }>;

/**
 * Who is asked first, and who when that one is out of order. A model that was
 * chosen and is gone since makes place for the default, which still needs a
 * consent of its own.
 */
export function chooseModels({ models, defaultModel }: Pick<AiRuntime, "models" | "defaultModel">, { aiModel, aiBackupModel }: Choices): ChosenModels {
  const find = (choice: AiModelChoice | null) => choice === null ? undefined : findModel(choice.provider, choice.id, models);
  const main = find(aiModel) ?? defaultModel;
  const backup = find(aiBackupModel);
  return { main, backup: backup === undefined || backup === main ? null : backup };
}

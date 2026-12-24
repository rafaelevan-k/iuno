import { describeAiProvider, findModel } from "@iuno/ai";
import { PROBLEM_CODES, type AiModelChoice, type AiModelObstacle, type ReplaceSettings, type Settings } from "@iuno/contracts";
import type { ConsentRepository, UserSettingsRecord, UserSettingsRepository, UserSettingsRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { DEFAULT_SETTINGS, isAiProcessingAllowed } from "@iuno/domain/profile";

import { modelObstacle, type AiRuntime } from "../ai/runtime.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { listLatestConsents } from "./consents.js";

const normalize = (value: string, fractionDigits = MONEY_FRACTION_DIGITS) =>
  formatDecimal(parseDecimal(value, fractionDigits), fractionDigits);

/** Keeps the first spelling of a name. */
const uniqueIgnoringCase = (values: string[]) => {
  const keys = values.map((value) => value.toLowerCase());
  return values.filter((_value, index) => keys.indexOf(keys[index]!) === index);
};

const toRecord = (input: ReplaceSettings): UserSettingsRecord => ({
  ...input,
  maxAssetClassExposure: Object.fromEntries(
    Object.entries(input.maxAssetClassExposure).map(([assetClass, share]) => [assetClass, normalize(share)]),
  ),
  excludedInstrumentIds: uniqueIgnoringCase(input.excludedInstrumentIds.map((id) => id.toLowerCase())),
  excludedIssuers: uniqueIgnoringCase(input.excludedIssuers),
});

function toSettings(row: UserSettingsRow | undefined): Settings {
  if (row === undefined) return { ...DEFAULT_SETTINGS, version: 0, updatedAt: null };
  return {
    version: row.version,
    maxAssetClassExposure: row.maxAssetClassExposure as Settings["maxAssetClassExposure"],
    maxIssuerExposure: normalize(row.maxIssuerExposure),
    excludedInstrumentIds: row.excludedInstrumentIds,
    excludedIssuers: row.excludedIssuers,
    cashBuffer: normalize(row.cashBuffer),
    aiEnabled: row.aiEnabled,
    aiModel: row.aiModel,
    aiBackupModel: row.aiBackupModel,
    monthlyAiBudget: normalize(row.monthlyAiBudget),
    retentionDays: row.retentionDays as Settings["retentionDays"],
    behaviorSignals: row.behaviorSignals as Settings["behaviorSignals"],
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The defaults, as version 0, until something is changed. */
export const readSettings = async (settings: Pick<UserSettingsRepository, "get">): Promise<Settings> => toSettings(await settings.get());

const OBSTACLE_MESSAGES: Record<AiModelObstacle, string> = {
  not_configured: "API key untuk penyedia model ini belum ada di server.",
  no_price: "Harga model ini belum diisi di server, jadi budget kamu tidak bisa dijaga.",
  not_evaluated: "Model ini belum lolos evaluasi Iuno dengan prompt yang sekarang, jadi belum boleh dipakai.",
};

const isSame = (left: AiModelChoice | null, right: AiModelChoice | null) => left?.provider === right?.provider && left?.id === right?.id;

type AiSources = Readonly<{ consents: ConsentRepository; ai: AiRuntime }>;

export class SettingsService {
  constructor(
    private readonly settings: UserSettingsRepository,
    private readonly sources: AiSources,
  ) {}

  get(): Promise<Settings> {
    return readSettings(this.settings);
  }

  async replace(input: ReplaceSettings, context: MutationContext): Promise<Settings> {
    const record = toRecord(input);
    // Before the transaction, because that has a connection of its own. A model is not asked without looking again.
    const consents = await listLatestConsents(this.sources.consents);
    return this.settings.withSettingsTransaction(context, async (settings) => {
      const current = await readSettings(settings);
      assertIfMatch(context.ifMatch, current);
      this.assertModels(input, current, consents);
      const known = new Set(await settings.findKnownInstruments(record.excludedInstrumentIds));
      const unknown = input.excludedInstrumentIds.findIndex((id) => !known.has(id.toLowerCase()));
      if (unknown >= 0) {
        const message = "Instrumen ini tidak ditemukan.";
        throw new ApiError(PROBLEM_CODES.validationError, message, [
          { path: ["body", "excludedInstrumentIds", String(unknown)], code: "custom", message },
        ]);
      }
      return toSettings(await settings.save(record));
    });
  }

  /** Only looks at what changes, so that a model that is gone does not keep anybody from their other settings. */
  private assertModels(input: ReplaceSettings, current: Settings, consents: Awaited<ReturnType<typeof listLatestConsents>>) {
    const { ai } = this.sources;
    const reject = (field: "aiModel" | "aiBackupModel", message: string, code: "validationError" | "consentRequired" = "validationError") =>
      new ApiError(PROBLEM_CODES[code], message, [{ path: ["body", field], code: "custom", message }]);

    for (const field of ["aiModel", "aiBackupModel"] as const) {
      const choice = input[field];
      if (choice === null || isSame(choice, current[field])) continue;
      const model = findModel(choice.provider, choice.id, ai.models);
      if (model === undefined) throw reject(field, "Model ini tidak ada di server.");
      const obstacle = modelObstacle(ai, model);
      if (obstacle !== null) throw reject(field, OBSTACLE_MESSAGES[obstacle]);
      if (!isAiProcessingAllowed(consents, { provider: model.provider, includesJournal: false })) {
        throw reject(field, `Setujui pemrosesan oleh ${describeAiProvider(model.provider).name} lebih dulu.`, "consentRequired");
      }
    }
    if (input.aiBackupModel !== null && isSame(input.aiBackupModel, input.aiModel ?? { provider: ai.defaultModel.provider, id: ai.defaultModel.id })) {
      throw reject("aiBackupModel", "Pilih model cadangan yang berbeda dari model utama.");
    }
  }
}

export type SettingsOperations = Pick<SettingsService, "get" | "replace">;

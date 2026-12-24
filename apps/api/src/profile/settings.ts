import { PROBLEM_CODES, type ReplaceSettings, type Settings } from "@iuno/contracts";
import type { UserSettingsRecord, UserSettingsRepository, UserSettingsRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";

import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";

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
    monthlyAiBudget: normalize(row.monthlyAiBudget),
    retentionDays: row.retentionDays as Settings["retentionDays"],
    behaviorSignals: row.behaviorSignals as Settings["behaviorSignals"],
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class SettingsService {
  constructor(private readonly settings: UserSettingsRepository) {}

  /** The defaults, as version 0, until something is changed. */
  async get(): Promise<Settings> {
    return toSettings(await this.settings.get());
  }

  async replace(input: ReplaceSettings, context: MutationContext): Promise<Settings> {
    const record = toRecord(input);
    return this.settings.withSettingsTransaction(context, async (settings) => {
      assertIfMatch(context.ifMatch, await settings.get() ?? { version: 0 });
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
}

export type SettingsOperations = Pick<SettingsService, "get" | "replace">;

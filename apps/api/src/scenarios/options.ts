import type { ScenarioAssumptions, ScenarioOptions, ScenarioParameters, ScenarioPreset } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { SCENARIO_ASSUMPTIONS, SCENARIO_LIMITS, SCENARIO_PRESETS, type ScenarioParameters as DomainParameters, type ScenarioPresetId } from "@iuno/domain/scenarios";

const PERCENT_FRACTION_DIGITS = 2;

const toBps = (percent: string) => Number(parseDecimal(percent, PERCENT_FRACTION_DIGITS));
export const percentFromBps = (bps: number) => formatDecimal(BigInt(Math.round(bps)), PERCENT_FRACTION_DIGITS);

export const toDomainParameters = (parameters: ScenarioParameters): DomainParameters => ({
  rateChangeBps: toBps(parameters.rateChange),
  marketDropBps: toBps(parameters.marketDropPercent),
  incomeDropBps: toBps(parameters.incomeDropPercent),
  incomeDropMonths: parameters.incomeDropMonths,
  contributionChangeBps: toBps(parameters.contributionChangePercent),
});

export const toParameters = (parameters: DomainParameters): ScenarioParameters => ({
  rateChange: percentFromBps(parameters.rateChangeBps),
  marketDropPercent: percentFromBps(parameters.marketDropBps),
  incomeDropPercent: percentFromBps(parameters.incomeDropBps),
  incomeDropMonths: parameters.incomeDropMonths,
  contributionChangePercent: percentFromBps(parameters.contributionChangeBps),
});

export const ASSUMPTIONS: ScenarioAssumptions = {
  version: SCENARIO_ASSUMPTIONS.version,
  marketSensitivity: Object.fromEntries(Object.entries(SCENARIO_ASSUMPTIONS.marketSensitivity).map(([assetClass, share]) => [assetClass, String(share)])) as ScenarioAssumptions["marketSensitivity"],
  annualReturnPercent: "0",
};

const PRESET_TEXTS: Record<ScenarioPresetId, Pick<ScenarioPreset, "name" | "description">> = {
  rate_up: { name: "Suku bunga naik", description: "Suku bunga pasar naik 1 poin persentase. Harga obligasi biasanya turun." },
  rate_down: { name: "Suku bunga turun", description: "Suku bunga pasar turun 1 poin persentase. Harga obligasi biasanya naik." },
  market_correction: { name: "Koreksi pasar", description: "Harga saham turun 20%." },
  market_crash: { name: "Pasar jatuh", description: "Harga saham turun 50%." },
  income_loss: { name: "Kehilangan pemasukan", description: "Tidak ada pemasukan selama 3 bulan." },
  contribution_halved: { name: "Kontribusi jadi setengah", description: "Budget investasi bulanan turun 50%." },
  crisis: { name: "Krisis gabungan", description: "Harga saham turun 40%, suku bunga naik 2 poin persentase, dan pemasukan turun 50% selama 6 bulan." },
};

const percentLimits = ({ minimum, maximum }: { minimum: number; maximum: number }) => ({ minimum: minimum / 100, maximum: maximum / 100 });

export const SCENARIO_OPTIONS: ScenarioOptions = {
  assumptions: ASSUMPTIONS,
  limits: {
    rateChange: percentLimits(SCENARIO_LIMITS.rateChangeBps),
    marketDropPercent: percentLimits(SCENARIO_LIMITS.marketDropBps),
    incomeDropPercent: percentLimits(SCENARIO_LIMITS.incomeDropBps),
    incomeDropMonths: { ...SCENARIO_LIMITS.incomeDropMonths },
    contributionChangePercent: percentLimits(SCENARIO_LIMITS.contributionChangeBps),
  },
  presets: SCENARIO_PRESETS.map(({ id, parameters }) => ({ id, ...PRESET_TEXTS[id], parameters: toParameters(parameters) })),
};

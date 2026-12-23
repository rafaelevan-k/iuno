import type { InstrumentClass } from "../instruments/index.js";

/**
 * How far each class falls for every percent that stock prices fall. A product
 * decision, explained in `docs/scenarios.md`. A change needs another version,
 * so that an older result can still be explained.
 */
export const SCENARIO_ASSUMPTIONS = {
  version: "scenario-v1",
  /** In percent of the fall of stock prices. */
  marketSensitivity: {
    cash: 0,
    money_market_fund: 0,
    government_bond: 10,
    bond_fund: 15,
    corporate_bond: 30,
    equity_fund: 100,
    equity: 100,
  } satisfies Record<InstrumentClass, number>,
} as const;

/** All percentages are in hundredths, so 250 is 2.5%. */
export type ScenarioParameters = Readonly<{
  /** Percentage points that market interest rates change. */
  rateChangeBps: number;
  /** How far stock prices fall. */
  marketDropBps: number;
  /** Part of the income that is lost, for `incomeDropMonths`. */
  incomeDropBps: number;
  incomeDropMonths: number;
  /** Change of what is invested each month. */
  contributionChangeBps: number;
}>;

export const NO_CHANGE: ScenarioParameters = { rateChangeBps: 0, marketDropBps: 0, incomeDropBps: 0, incomeDropMonths: 3, contributionChangeBps: 0 };

/** Beyond these the assumptions say nothing useful any more. */
export const SCENARIO_LIMITS = {
  rateChangeBps: { minimum: -500, maximum: 500 },
  marketDropBps: { minimum: 0, maximum: 9_000 },
  incomeDropBps: { minimum: 0, maximum: 10_000 },
  incomeDropMonths: { minimum: 1, maximum: 24 },
  contributionChangeBps: { minimum: -10_000, maximum: 20_000 },
} as const satisfies Record<keyof ScenarioParameters, { minimum: number; maximum: number }>;

export const SCENARIO_PRESETS = [
  { id: "rate_up", parameters: { ...NO_CHANGE, rateChangeBps: 100 } },
  { id: "rate_down", parameters: { ...NO_CHANGE, rateChangeBps: -100 } },
  { id: "market_correction", parameters: { ...NO_CHANGE, marketDropBps: 2_000 } },
  { id: "market_crash", parameters: { ...NO_CHANGE, marketDropBps: 5_000 } },
  { id: "income_loss", parameters: { ...NO_CHANGE, incomeDropBps: 10_000, incomeDropMonths: 3 } },
  { id: "contribution_halved", parameters: { ...NO_CHANGE, contributionChangeBps: -5_000 } },
  { id: "crisis", parameters: { rateChangeBps: 200, marketDropBps: 4_000, incomeDropBps: 5_000, incomeDropMonths: 6, contributionChangeBps: 0 } },
] as const satisfies readonly { id: string; parameters: ScenarioParameters }[];

export type ScenarioPresetId = (typeof SCENARIO_PRESETS)[number]["id"];

export function assertScenario(parameters: ScenarioParameters): void {
  for (const [name, { minimum, maximum }] of Object.entries(SCENARIO_LIMITS)) {
    const value = parameters[name as keyof ScenarioParameters];
    if (!Number.isInteger(value) || value < minimum || value > maximum) throw new RangeError(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
}

import type { ApiConfig } from "@iuno/config";
import { createEodhdProvider, type AutomaticPriceProvider } from "@iuno/data-adapters";

export type PriceSource = {
  provider: AutomaticPriceProvider;
  /** What the plan allows between two midnights in GMT. Each instrument is then asked for once during trading at most, and once after it. */
  callsPerDay?: number;
};

/** Sources that are asked every trading day, the preferred one first. See docs/data-sources.md for how to add one. */
export function createPriceSources({ eodhd }: Pick<ApiConfig, "eodhd">): PriceSource[] {
  return eodhd === undefined ? [] : [{ provider: createEodhdProvider({ apiKey: eodhd.apiKey }), callsPerDay: eodhd.callsPerDay }];
}

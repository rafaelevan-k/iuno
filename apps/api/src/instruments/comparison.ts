import type { ComparisonIssue, Instrument, InstrumentComparison } from "@iuno/contracts";
import type { InstrumentRepository } from "@iuno/db";
import { assessComparison } from "@iuno/domain/instruments";
import { METRIC_FORMULA_VERSION } from "@iuno/domain/metrics";
import type { PriceMaxAge } from "@iuno/domain/prices";

import { jakartaDateOf } from "../jakarta-time.js";
import type { MetricService } from "./metrics.js";
import { toInstrument } from "./service.js";

export interface ComparisonOperations {
  compare(ids: readonly string[]): Promise<InstrumentComparison>;
}

/** Puts instruments next to each other over the same days. It never says which one is better. */
export class ComparisonService implements ComparisonOperations {
  constructor(
    private readonly catalog: Pick<InstrumentRepository, "get">,
    private readonly metrics: Pick<MetricService, "get">,
    private readonly priceMaxAge?: PriceMaxAge,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async compare(ids: readonly string[]): Promise<InstrumentComparison> {
    const rows = await Promise.all(ids.map((id) => this.catalog.get(id)));
    const instruments = new Map<string, Instrument>();
    const missing: string[] = [];
    const merged: string[] = [];
    ids.forEach((id, index) => {
      const row = rows[index];
      if (row === undefined) missing.push(id);
      else if (instruments.has(row.id)) merged.push(row.id);
      else instruments.set(row.id, toInstrument(row, this.priceMaxAge));
    });

    const shown = [...instruments.values()];
    const { comparable, pricesThrough, issues } = assessComparison(shown.map((instrument) => ({
      ...instrument,
      latestPriceOn: instrument.price && jakartaDateOf(new Date(instrument.price.asOf)),
    })), jakartaDateOf(this.now()));
    const about = (code: "not_found" | "merged", instrumentIds: string[]): ComparisonIssue[] => instrumentIds.length === 0 ? [] : [{ code, instrumentIds }];
    return {
      comparable,
      issues: [...about("not_found", missing), ...about("merged", [...new Set(merged)]), ...issues],
      pricesThrough,
      formulaVersion: METRIC_FORMULA_VERSION,
      instruments: await Promise.all(shown.map(async (instrument) => ({
        instrument,
        metrics: comparable ? (await this.metrics.get(instrument.id, { through: pricesThrough })).metrics : [],
      }))),
    };
  }
}

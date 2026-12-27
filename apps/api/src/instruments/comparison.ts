import type { ComparisonIssue, Instrument, InstrumentComparison, InstrumentMetrics } from "@iuno/contracts";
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
    private readonly catalog: Pick<InstrumentRepository, "getMany">,
    private readonly metrics: Pick<MetricService, "getAll">,
    private readonly priceMaxAge?: PriceMaxAge,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async compare(ids: readonly string[]): Promise<InstrumentComparison> {
    const asked = new Map((await this.catalog.getMany([...ids])).map((row) => [row.id, row]));
    // An instrument that was merged answers as the one that replaced it.
    const replacements = new Map((await this.catalog.getMany([...asked.values()].flatMap(({ mergedIntoId }) => mergedIntoId ?? []))).map((row) => [row.id, row]));
    const instruments = new Map<string, Instrument>();
    const missing: string[] = [];
    const merged: string[] = [];
    ids.forEach((id) => {
      const found = asked.get(id);
      const row = found?.mergedIntoId == null ? found : replacements.get(found.mergedIntoId);
      if (row === undefined) missing.push(id);
      else if (instruments.has(row.id)) merged.push(row.id);
      else instruments.set(row.id, toInstrument(row, this.priceMaxAge));
    });

    const shown = [...instruments.values()];
    const { comparable, pricesThrough, issues } = assessComparison(shown.map((instrument) => ({
      ...instrument,
      latestPriceOn: instrument.price && jakartaDateOf(new Date(instrument.price.asOf)),
    })), jakartaDateOf(this.now()));
    const metrics = comparable ? await this.metrics.getAll(shown.map(({ id }) => id), { through: pricesThrough }) : new Map<string, InstrumentMetrics>();
    const about = (code: "not_found" | "merged", instrumentIds: string[]): ComparisonIssue[] => instrumentIds.length === 0 ? [] : [{ code, instrumentIds }];
    return {
      comparable,
      issues: [...about("not_found", missing), ...about("merged", [...new Set(merged)]), ...issues],
      pricesThrough,
      formulaVersion: METRIC_FORMULA_VERSION,
      instruments: shown.map((instrument) => ({ instrument, metrics: metrics.get(instrument.id)?.metrics ?? [] })),
    };
  }
}

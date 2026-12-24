import { createHash } from "node:crypto";

import { PROBLEM_CODES, type AssetClass, type InstrumentMetric, type InstrumentMetrics } from "@iuno/contracts";
import { MetricRepository, type InstrumentFactRow, type IunoDatabase, type PriceRow } from "@iuno/db";
import { parseDecimal } from "@iuno/domain/decimal";
import { calculateMetrics, METRIC_FORMULA_VERSION, METRIC_UNITS, type MetricGap, type MetricValue, type PricePoint } from "@iuno/domain/metrics";
import { adjustUnitPrice, UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";

import { ApiError } from "../http/errors.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { toUnitActions } from "./corporate-actions.js";
import { factsOf } from "./service.js";

type Instrument = NonNullable<Awaited<ReturnType<MetricRepository["getInstrument"]>>>;
type DailyPrice = PricePoint & { snapshot: PriceRow };

/** One price a day, in the units of today. `rows` are oldest first, and the last one of a day counts. */
export function toDailyPrices(instrumentId: string, rows: readonly PriceRow[], actions: readonly UnitAction[], now: Date): DailyPrice[] {
  const own = actions.filter((action) => action.instrumentId === instrumentId);
  const days = new Map<string, DailyPrice>();
  for (const snapshot of rows) {
    if (snapshot.instrumentId !== instrumentId) continue;
    const date = jakartaDateOf(snapshot.asOf);
    const unitPrice = adjustUnitPrice(parseDecimal(snapshot.unitPrice, UNIT_PRICE_FRACTION_DIGITS), { pricedAt: snapshot.asOf, wantedAt: now }, own);
    days.set(date, { date, unitPrice, snapshot });
  }
  return [...days.values()];
}

function toFact(instrument: Instrument, metric: MetricValue, prices: readonly DailyPrice[]): InstrumentFactRow {
  const { type, value, from, asOf, inputs, basedOn } = metric;
  const snapshot = basedOn === "prices" ? prices.find(({ date }) => date === asOf)?.snapshot : undefined;
  if (basedOn === "prices" && snapshot === undefined) throw new Error(`There is no price for ${type} on ${asOf}`);
  const moment = snapshot?.asOf ?? startOfJakartaDate(asOf);
  return {
    instrumentId: instrument.id,
    marketSnapshotId: snapshot?.id ?? null,
    factType: type,
    numericValue: value,
    unit: METRIC_UNITS[type],
    asOf: moment,
    receivedAt: snapshot?.receivedAt ?? new Date(Math.max(instrument.updatedAt.getTime(), moment.getTime())),
    formulaVersion: METRIC_FORMULA_VERSION,
    snapshotVersion: createHash("sha256").update(JSON.stringify([from, asOf, inputs])).digest("hex"),
  };
}

export type MetricOptions = {
  /** Ends every period on this day instead of at the latest price. */
  through?: string | null;
};

export interface MetricOperations {
  get(instrumentId: string, options?: MetricOptions): Promise<InstrumentMetrics>;
}

/**
 * Always calculated from the prices and facts as they are now. A value is stored
 * the first time it is seen, so everything that is shown has a fact to refer to.
 */
export class MetricService implements MetricOperations {
  constructor(
    private readonly repository: MetricRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(instrumentId: string, { through }: MetricOptions = {}): Promise<InstrumentMetrics> {
    const instrument = await this.repository.getInstrument(instrumentId);
    if (instrument === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
    const now = this.now();
    const assetClass = instrument.assetClass as AssetClass;
    const facts = factsOf(instrument);
    const benchmarkId = facts.benchmark === null ? undefined : await this.repository.findBenchmark(facts.benchmark, instrument.id);
    const ids = [instrument.id, ...(benchmarkId === undefined ? [] : [benchmarkId])];
    const [rows, corporateActions] = await Promise.all([this.repository.listPrices(ids), this.repository.listCorporateActions(ids)]);
    const actions = toUnitActions(corporateActions);
    const prices = toDailyPrices(instrument.id, rows, actions, now);
    const noBenchmark: MetricGap = facts.benchmark === null ? { code: "missing_facts", facts: ["benchmark"] } : { code: "unknown_benchmark" };
    const today = jakartaDateOf(now);

    const metrics = calculateMetrics({
      assetClass,
      prices,
      through: through ?? undefined,
      benchmark: benchmarkId === undefined ? noBenchmark : toDailyPrices(benchmarkId, rows, actions, now),
      facts: { ...facts, verifiedOn: instrument.metadataVerifiedOn },
      matured: instrument.status === "matured"
        || (facts.maturityDate !== null && facts.maturityDate <= today)
        || corporateActions.some((action) => action.instrumentId === instrument.id && action.type === "bond_maturity" && action.effectiveDate <= today),
    });
    const values = metrics.filter((metric): metric is MetricValue => !("gap" in metric));
    const factIds = await this.repository.ensureFacts(values.map((metric) => toFact(instrument, metric, prices)));
    const factIdOf = new Map(values.map(({ type }, index) => [type, factIds[index]]));
    return {
      instrumentId: instrument.id,
      assetClass,
      formulaVersion: METRIC_FORMULA_VERSION,
      metrics: metrics.map((metric): InstrumentMetric => {
        const described = { type: metric.type, unit: METRIC_UNITS[metric.type] };
        if ("gap" in metric) return { status: "unavailable", ...described, reason: metric.gap };
        const factId = factIdOf.get(metric.type);
        if (factId === undefined) throw new Error(`The fact ${metric.type} was not stored`);
        return { status: "available", ...described, value: metric.value, from: metric.from, asOf: metric.asOf, factId };
      }),
    };
  }
}

/**
 * Stores the metrics of these instruments, or of the whole catalog, so that
 * their history is complete even when nobody looks. Doing it twice adds nothing.
 */
export async function calculateEveryMetric(db: IunoDatabase, { instrumentIds, signal, now }: { instrumentIds?: readonly string[] | undefined; signal: AbortSignal; now?: () => Date }): Promise<void> {
  const repository = new MetricRepository(db);
  const service = new MetricService(repository, now);
  const failures: unknown[] = [];
  for (const id of instrumentIds ?? await repository.listInstrumentIds()) {
    if (signal.aborted) return;
    // One instrument with impossible data must not hold up the others.
    await service.get(id).catch((error: unknown) => failures.push(error));
  }
  if (failures.length > 0) throw failures[0];
}

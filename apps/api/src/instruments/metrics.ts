import { createHash } from "node:crypto";

import { PROBLEM_CODES, type AssetClass, type InstrumentMetric, type InstrumentMetrics } from "@iuno/contracts";
import { MetricRepository, type InstrumentFactRow, type IunoDatabase, type PriceRow, type UnitPriceRow } from "@iuno/db";
import { parseDecimal } from "@iuno/domain/decimal";
import { calculateMetrics, METRIC_FORMULA_VERSION, METRIC_UNITS, type MetricGap, type MetricValue, type PricePoint } from "@iuno/domain/metrics";
import { adjustUnitPrice, UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";

import { ApiError } from "../http/errors.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { toUnitActions } from "./corporate-actions.js";
import { factsOf } from "./service.js";

/** Years of prices of this many instruments are in memory at once. */
const AT_ONCE = 25;

type Instrument = Awaited<ReturnType<MetricRepository["listInstruments"]>>[number]["instrument"];
type DailyPrice<Row extends UnitPriceRow = PriceRow> = PricePoint & { snapshot: Row };

/** Those of each instrument, in the order they had. */
export function byInstrument<Row extends UnitPriceRow>(rows: readonly Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.instrumentId);
    if (group === undefined) groups.set(row.instrumentId, [row]);
    else group.push(row);
  }
  return groups;
}

/** One price a day, in the units of today. `rows` are oldest first, and the last one of a day counts. */
export function toDailyPrices<Row extends UnitPriceRow>(instrumentId: string, rows: readonly Row[], actions: readonly UnitAction[], now: Date): DailyPrice<Row>[] {
  const own = actions.filter((action) => action.instrumentId === instrumentId);
  const days = new Map<string, DailyPrice<Row>>();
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

  async get(instrumentId: string, options?: MetricOptions): Promise<InstrumentMetrics> {
    const metrics = (await this.getAll([instrumentId], options)).get(instrumentId);
    if (metrics === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
    return metrics;
  }

  /** By the IDs that were asked for. What does not exist is left out. */
  async getAll(instrumentIds: readonly string[], options: MetricOptions = {}): Promise<Map<string, InstrumentMetrics>> {
    const all = new Map<string, InstrumentMetrics>();
    for (let start = 0; start < instrumentIds.length; start += AT_ONCE) {
      for (const [id, metrics] of await this.calculate(instrumentIds.slice(start, start + AT_ONCE), options)) all.set(id, metrics);
    }
    return all;
  }

  private async calculate(askedIds: readonly string[], { through }: MetricOptions): Promise<[string, InstrumentMetrics][]> {
    const now = this.now();
    const today = jakartaDateOf(now);
    const asked = (await this.repository.listInstruments(askedIds)).map(({ askedId, instrument }) => ({ askedId, instrument, facts: factsOf(instrument) }));
    const benchmarks = await this.repository.findBenchmarks(asked.flatMap(({ instrument, facts: { benchmark } }) => benchmark === null ? [] : [{ instrumentId: instrument.id, benchmark }]));
    const ids = [...new Set([...asked.map(({ instrument }) => instrument.id), ...benchmarks.values()])];
    const [rows, corporateActions] = await Promise.all([this.repository.listPrices(ids).then(byInstrument), this.repository.listCorporateActions(ids)]);
    const actions = toUnitActions(corporateActions);
    const pricesOf = new Map(ids.map((id) => [id, toDailyPrices(id, rows.get(id) ?? [], actions, now)]));

    const calculated = asked.map(({ askedId, instrument, facts }) => {
      const prices = pricesOf.get(instrument.id) ?? [];
      const noBenchmark: MetricGap = facts.benchmark === null ? { code: "missing_facts", facts: ["benchmark"] } : { code: "unknown_benchmark" };
      const metrics = calculateMetrics({
        assetClass: instrument.assetClass as AssetClass,
        prices,
        through: through ?? undefined,
        benchmark: pricesOf.get(benchmarks.get(instrument.id) ?? "") ?? noBenchmark,
        facts: { ...facts, verifiedOn: instrument.metadataVerifiedOn },
        matured: instrument.status === "matured"
          || (facts.maturityDate !== null && facts.maturityDate <= today)
          || corporateActions.some((action) => action.instrumentId === instrument.id && action.type === "bond_maturity" && action.effectiveDate <= today),
      });
      return { askedId, instrument, metrics, facts: metrics.flatMap((metric) => "gap" in metric ? [] : toFact(instrument, metric, prices)) };
    });
    const factIds = await this.repository.ensureFacts(calculated.flatMap(({ facts }) => facts));

    let next = 0;
    return calculated.map(({ askedId, instrument, metrics }) => [askedId, {
      instrumentId: instrument.id,
      assetClass: instrument.assetClass as AssetClass,
      formulaVersion: METRIC_FORMULA_VERSION,
      metrics: metrics.map((metric): InstrumentMetric => {
        const described = { type: metric.type, unit: METRIC_UNITS[metric.type] };
        if ("gap" in metric) return { status: "unavailable", ...described, reason: metric.gap };
        const factId = factIds[next++];
        if (factId === undefined) throw new Error(`The fact ${metric.type} was not stored`);
        return { status: "available", ...described, value: metric.value, from: metric.from, asOf: metric.asOf, factId };
      }),
    }]);
  }
}

/**
 * Stores the metrics of these instruments, or of the whole catalog, so that
 * their history is complete even when nobody looks. Doing it twice adds nothing.
 */
export async function calculateEveryMetric(db: IunoDatabase, { instrumentIds, signal, now }: { instrumentIds?: readonly string[] | undefined; signal: AbortSignal; now?: () => Date }): Promise<void> {
  const repository = new MetricRepository(db);
  const service = new MetricService(repository, now);
  const ids = instrumentIds ?? await repository.listInstrumentIds();
  const failures: unknown[] = [];
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    if (signal.aborted) return;
    const some = ids.slice(start, start + AT_ONCE);
    // One instrument with impossible data must not hold up the others.
    await service.getAll(some).catch(async () => {
      for (const id of some) await service.getAll([id]).catch((error: unknown) => failures.push(error));
    });
  }
  if (failures.length > 0) throw failures[0];
}

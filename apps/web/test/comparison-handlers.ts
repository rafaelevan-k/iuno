import { InstrumentComparisonQuerySchema, InstrumentComparisonSchema, PROBLEM_CODES, type Instrument, type InstrumentComparison, type InstrumentMetric } from "@iuno/contracts";
import { assessComparison } from "@iuno/domain/instruments";
import { METRIC_UNITS, type MetricType } from "@iuno/domain/metrics";
import { http, HttpResponse } from "msw";
import { todayInJakarta } from "@/lib/format";
import { fixture } from "./fixtures";
import { problem } from "./problems";

type Reason = Extract<InstrumentMetric, { status: "unavailable" }>["reason"];
/** A value, or why there is none. */
export type Metrics = Partial<Record<MetricType, string | Reason>>;

const toMetric = ([type, result]: [string, string | Reason], asOf: string): InstrumentMetric => {
  const described = { type: type as MetricType, unit: METRIC_UNITS[type as MetricType] };
  return typeof result === "string"
    ? { status: "available", ...described, value: result, from: null, asOf, factId: crypto.randomUUID() }
    : { status: "unavailable", ...described, reason: result };
};

/** Decides like the API whether they suit each other. Put it before the handlers of the catalog. */
export function comparisonHandler(state: { instruments: Instrument[] }, metrics: Record<string, Metrics> = {}) {
  return http.get("*/v1/instruments/compare", ({ request }) => {
    const query = InstrumentComparisonQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return problem(request, 400, PROBLEM_CODES.validationError, "Permintaan tidak valid.");
    const { ids } = query.data;
    const found = ids.flatMap((id) => state.instruments.find((instrument) => instrument.id === id) ?? []);
    const missing = ids.filter((id) => !found.some((instrument) => instrument.id === id));
    const { comparable, pricesThrough, issues } = assessComparison(found.map((instrument) => ({ ...instrument, latestPriceOn: instrument.price?.asOf.slice(0, 10) ?? null })), todayInJakarta());
    return HttpResponse.json(fixture(InstrumentComparisonSchema, {
      comparable, pricesThrough,
      issues: [...(missing.length > 0 ? [{ code: "not_found" as const, instrumentIds: missing }] : []), ...issues],
      formulaVersion: "metrics-v1",
      instruments: found.map((instrument) => ({ instrument, metrics: comparable ? Object.entries(metrics[instrument.id] ?? {}).map((entry) => toMetric(entry, pricesThrough ?? todayInJakarta())) : [] })),
    } satisfies InstrumentComparison));
  });
}

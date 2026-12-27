import {
  IndicatorSchema,
  PercentSchema,
  PROBLEM_CODES,
  type ImportIndicators,
  type Indicator,
  type IndicatorHistory,
  type IndicatorImportResult,
  type IndicatorOverview,
  type IndicatorValue,
  type RecordIndicator,
  type ValidationIssue,
} from "@iuno/contracts";
import type { IndicatorRepository, IndicatorRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { findExtraCells, locateColumns, readCsvTable } from "@iuno/domain/imports";
import { z } from "zod";

import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf } from "../jakarta-time.js";

type Trace = Pick<MutationContext, "traceId">;

const FRACTION_DIGITS = 4;
/** `4.7500` and `4.75` are the same value. */
const canonical = (value: string) => formatDecimal(parseDecimal(value, FRACTION_DIGITS), FRACTION_DIGITS);

/** Days after which a newer value should have been published: each of them comes out about monthly. */
const MAX_AGE_DAYS: Readonly<Record<Indicator, number>> = {
  bi_rate: 45,
  inflation_yoy: 45,
  time_deposit_rate: 75,
  // Set for four months at a time.
  deposit_guarantee_rate: 135,
};

const LOWEST: Readonly<Record<Indicator, number>> = { bi_rate: 0, inflation_yoy: -20, time_deposit_rate: 0, deposit_guarantee_rate: 0 };
/** Above this it is a typing error, such as 475 for 4.75. */
const HIGHEST = 100;

const COLUMNS = { indicator: "indikator", date: "tanggal", value: "nilai" } as const;
const FIELDS = ["indicator", "date", "value"] as const;

const mapValue = (row: IndicatorRow): IndicatorValue => ({
  indicator: IndicatorSchema.parse(row.indicator),
  date: row.asOf,
  value: canonical(row.value),
  source: row.source,
  version: row.version,
  receivedAt: row.receivedAt.toISOString(),
});

export interface IndicatorOperations {
  overview(): Promise<IndicatorOverview>;
  history(indicator: Indicator): Promise<IndicatorHistory>;
  record(input: RecordIndicator, context: Trace): Promise<{ value: IndicatorValue; unchanged: boolean }>;
  importFile(input: ImportIndicators, context: Trace): Promise<IndicatorImportResult>;
}

/** Typed in or read from a file, because no official source offers all of them to programs. See docs/data-sources.md. */
export class IndicatorService implements IndicatorOperations {
  constructor(private readonly indicators: IndicatorRepository) {}

  async overview() {
    const latest = new Map((await this.indicators.listLatest()).map((row) => [row.indicator, row]));
    const today = Date.parse(jakartaDateOf(new Date()));
    return {
      items: IndicatorSchema.options.map((indicator) => {
        const row = latest.get(indicator);
        if (row === undefined) return { indicator, status: "missing" as const, latest: null };
        const days = (today - Date.parse(row.asOf)) / 86_400_000;
        return { indicator, status: days > MAX_AGE_DAYS[indicator] ? "stale" as const : "valid" as const, latest: mapValue(row) };
      }),
    };
  }

  async history(indicator: Indicator) {
    return { items: (await this.indicators.listCurrent([indicator])).map(mapValue) };
  }

  async record(input: RecordIndicator, context: Trace) {
    const problem = findProblem(input);
    if (problem !== null) throw new ApiError(PROBLEM_CODES.validationError, problem.message, [{ path: ["body", problem.field], code: "custom", message: problem.message }]);
    return this.indicators.withIndicatorTransaction(context, async (indicators) => {
      const { current, added } = await store([input], indicators);
      const [row] = [...added, ...current];
      if (row === undefined) throw new Error("The stored value was not returned");
      return { value: mapValue(row), unchanged: added.length === 0 };
    });
  }

  async importFile({ content, source }: ImportIndicators, context: Trace) {
    const values = readFile(content, source);
    return this.indicators.withIndicatorTransaction(context, async (indicators) => {
      const { length: storedCount } = (await store(values, indicators)).added;
      return { storedCount, unchangedCount: values.length - storedCount };
    });
  }
}

/** Adds those that say something else than what is `current`. No two of them are about the same indicator and day. */
async function store(values: RecordIndicator[], indicators: IndicatorRepository) {
  const keyOf = (indicator: string, date: string) => `${indicator} ${date}`;
  const [names, days] = [new Set(values.map(({ indicator }) => indicator)), new Set(values.map(({ date }) => date))];
  const current = await indicators.findCurrent([...names], [...days]);
  const known = new Map(current.map((row) => [keyOf(row.indicator, row.asOf), row]));
  const added = await indicators.add(values.flatMap(({ indicator, date, value, source }) => {
    const earlier = known.get(keyOf(indicator, date));
    if (earlier !== undefined && canonical(earlier.value) === canonical(value)) return [];
    return [{ indicator, asOf: date, value, source, version: (earlier?.version ?? 0) + 1 }];
  }));
  return { current, added };
}

function findProblem({ indicator, date, value }: Pick<RecordIndicator, "indicator" | "date" | "value">): { field: "date" | "value"; message: string } | null {
  if (date > jakartaDateOf(new Date())) return { field: "date", message: "Tanggal ini belum terjadi." };
  if (Number(value) < LOWEST[indicator] || Number(value) > HIGHEST) return { field: "value", message: `Nilai harus antara ${LOWEST[indicator]} dan ${HIGHEST} persen.` };
  return null;
}

function readFile(content: string, source: string): RecordIndicator[] {
  const refuse = (issues: ValidationIssue[]) => new ApiError(PROBLEM_CODES.validationError, issues[0]?.message, issues.slice(0, 100));
  const table = readCsvTable(content);
  if (table.problem !== undefined) throw refuse([{ path: ["body", "content"], code: "custom", message: table.problem }]);
  const { problems, places } = locateColumns(table.headers, COLUMNS, FIELDS);
  if (problems.length > 0) throw refuse(problems.map(({ message }) => ({ path: ["body", "content"], code: "custom", message })));
  if (table.rows.length === 0) throw refuse([{ path: ["body", "content"], code: "custom", message: "File ini hanya berisi judul kolom, belum ada nilai." }]);

  const issues: ValidationIssue[] = [];
  const seen = new Map<string, number>();
  const values = table.rows.flatMap((row): RecordIndicator[] => {
    const report = (message: string) => {
      issues.push({ path: ["body", "content", row.rowNumber], code: "custom", message: `Baris ${row.rowNumber}: ${message}` });
      return [];
    };
    const extra = findExtraCells(row, table.headers.length);
    if (extra !== null) return report(extra);
    const cell = (field: (typeof FIELDS)[number]) => row.cells[places.get(field) ?? -1]?.trim() ?? "";
    const indicator = IndicatorSchema.safeParse(cell("indicator"));
    if (!indicator.success) return report(`Indikator harus salah satu dari ${IndicatorSchema.options.join(", ")}.`);
    const date = z.iso.date().safeParse(cell("date"));
    if (!date.success) return report("Tanggal harus berbentuk 2026-12-31.");
    // A percentage never has separators for thousands, so a comma can only be the decimal one.
    const value = PercentSchema.safeParse(cell("value").replace(/\s*%$/, "").replace(",", "."));
    if (!value.success) return report("Nilai harus berupa persen, misalnya 4,75.");
    const problem = findProblem({ indicator: indicator.data, date: date.data, value: value.data });
    if (problem !== null) return report(problem.message);
    const key = `${indicator.data} ${date.data}`;
    const earlier = seen.get(key);
    if (earlier !== undefined) return report(`Indikator dan tanggalnya sama dengan baris ${earlier}.`);
    seen.set(key, row.rowNumber);
    return [{ indicator: indicator.data, date: date.data, value: value.data, source }];
  });
  if (issues.length > 0) throw refuse(issues);
  return values;
}

import {
  PROBLEM_CODES,
  type CommitPriceImport,
  type PreviewPriceImport,
  type PriceHistoryQuery,
  type PriceImportPreview,
  type PriceImportResult,
  type PriceImportRow,
  type PriceSnapshot,
  type PriceSnapshotPage,
  type PriceWarning,
  type RecordPrice,
  type ValidationIssue,
} from "@iuno/contracts";
import {
  csvPriceProvider,
  manualPriceProvider,
  ProviderRequestError,
  rowNumberOf,
  type NormalizedPrice,
  type PriceProvider,
  type RawPrice,
} from "@iuno/data-adapters";
import type { PricePosition, PriceRecord, PriceRepository, PriceRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { detectDelimiter } from "@iuno/domain/imports";
import { adjustUnitPrice, InstrumentIndex, UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";
import { assessPrices, type DatedPrice, type PriceAssessment } from "@iuno/domain/prices";
import { z } from "zod";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { toUnitActions } from "../instruments/corporate-actions.js";
import { endOfJakartaDate, jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { describeDay, describePrice } from "../wording.js";

type Trace = Pick<MutationContext, "traceId">;
type PricedInstrument = Awaited<ReturnType<PriceRepository["listPricedInstruments"]>>[number];
type Issue = PriceImportRow["issues"][number];

/** A price as its provider understood it, before anything was compared. */
type Incoming = { key: number; raw: RawPrice; normalized: NormalizedPrice; instrument: PricedInstrument | undefined };

type Judged = Pick<PriceImportRow, "status" | "issues" | "replaces"> & Incoming & {
  warnings: readonly PriceWarning[];
  /** Who gave the price that it would replace. */
  replacesSource: string | null;
  /** Where it goes in the history of its source. */
  version: number;
};

const inUnits = (price: string) => parseDecimal(price, UNIT_PRICE_FRACTION_DIGITS);
const canonical = (price: string) => formatDecimal(inUnits(price), UNIT_PRICE_FRACTION_DIGITS);

function describeWarning(warning: PriceWarning, { comparedWith, changeBps }: PriceAssessment, assetClass: string | undefined): Issue {
  if (warning === "weekend" || comparedWith === null || changeBps === null) {
    return { field: "date", message: "Tanggal ini Sabtu atau Minggu, saat bursa tutup. Periksa lagi tanggalnya." };
  }
  const percent = (Math.abs(changeBps) / 100).toLocaleString("id-ID", { maximumFractionDigits: 1 });
  return { field: "unitPrice", message: `${changeBps > 0 ? "Naik" : "Turun"} ${percent}% dari ${describePrice(comparedWith.unitPrice)} pada ${describeDay(comparedWith.date)}. Periksa lagi angkanya.${assetClass === "equity" ? " Kalau ini akibat stock split atau saham bonus, catat dulu aksi korporasinya." : ""}` };
}

/** `actions` are those of the same instrument. */
const mapSnapshot = (row: PriceRow, actions: readonly UnitAction[]): PriceSnapshot => ({
  id: row.id,
  instrumentId: row.instrumentId,
  date: jakartaDateOf(row.asOf),
  unitPrice: canonical(row.unitPrice),
  adjustedUnitPrice: formatDecimal(adjustUnitPrice(inUnits(row.unitPrice), { pricedAt: row.asOf, wantedAt: new Date() }, actions), UNIT_PRICE_FRACTION_DIGITS),
  source: row.source,
  quality: row.qualityStatus === "valid" ? "valid" : "warning",
  // Written by this service, so every one of them is known.
  warnings: row.qualityIssues as PriceWarning[],
  version: row.version,
  receivedAt: row.receivedAt.toISOString(),
});

const momentKey = (instrumentId: string, asOf: string | Date, source = "") => JSON.stringify([instrumentId, new Date(asOf).getTime(), source]);

export interface PriceOperations {
  record(input: RecordPrice, context: Trace): Promise<{ snapshot: PriceSnapshot; unchanged: boolean }>;
  previewImport(input: PreviewPriceImport): Promise<PriceImportPreview>;
  commitImport(input: CommitPriceImport, context: Trace): Promise<PriceImportResult>;
  history(instrumentId: string, query: PriceHistoryQuery): Promise<PriceSnapshotPage>;
}

/** What became of a price that nobody looked at. */
export type FetchedPriceOutcome =
  | { outcome: "stored" | "unchanged"; reason: null }
  | { outcome: "held"; reason: "UNREADABLE" | "OTHER_INSTRUMENT" | "OTHER_SOURCE" | "UNUSUAL_CHANGE" | "WEEKEND" };

/** The one way in for prices: whatever the source is, it is judged and stored here. */
export class PriceService implements PriceOperations {
  constructor(
    private readonly prices: PriceRepository,
    /** Runs once new prices are stored for good. It cannot undo them, so it must not fail. */
    private readonly afterStored: (stored: Trace & { instrumentIds: string[] }) => Promise<void> = async () => {},
  ) {}

  async record({ acceptWarnings, ...input }: RecordPrice, context: Trace) {
    const result = await this.prices.withPriceTransaction(context, async (prices) => {
      const [incoming] = await this.collect(manualPriceProvider, await manualPriceProvider.fetch(input), prices);
      if (incoming === undefined) throw new Error("The manual provider gave no price");
      if (incoming.instrument === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
      const [judged] = await this.judge([incoming], prices);
      const actions = toUnitActions(await prices.listCorporateActions([incoming.instrument.id]));
      if (judged === undefined) throw new Error("The price was not judged");
      const problems = judged.issues.map(({ field, message }, index): ValidationIssue => ({
        path: ["body", ...(field === null ? [] : [field === "instrument" ? "instrumentId" : field])],
        code: judged.warnings[index] ?? "custom",
        message,
      }));
      if (judged.status === "error") throw new ApiError(PROBLEM_CODES.validationError, problems[0]?.message, problems);
      if (judged.status === "warning" && !acceptWarnings) throw new ApiError(PROBLEM_CODES.confirmationRequired, "Harga ini terlihat tidak wajar. Periksa lagi sebelum menyimpannya.", problems);
      if (judged.status === "unchanged") {
        const stored = (await prices.listAll([incoming.instrument.id])).findLast(({ asOf }) => asOf.toISOString() === judged.normalized.asOf);
        if (stored !== undefined) return { snapshot: mapSnapshot(stored, actions), unchanged: true };
      }
      const [added] = await prices.add([toRecord(judged, manualPriceProvider.normalizationVersion, new Date())]);
      if (added === undefined) throw new Error("The stored price was not returned");
      return { snapshot: mapSnapshot(added, actions), unchanged: false };
    });
    if (!result.unchanged) await this.afterStored({ traceId: context.traceId, instrumentIds: [result.snapshot.instrumentId] });
    return result;
  }

  /**
   * Stores what a source sent by itself. Nobody can confirm it, so whatever
   * looks wrong is left out, and a price from elsewhere is never replaced.
   */
  async storeFetched<Request>(provider: PriceProvider<Request>, instrumentId: string, records: readonly RawPrice[], context: Trace): Promise<FetchedPriceOutcome[]> {
    return this.prices.withPriceTransaction({ ...context, actorType: "provider" }, async (prices) => {
      const judged = await this.judge(await this.collect(provider, records, prices), prices);
      const outcomes = judged.map((row): FetchedPriceOutcome => {
        if (row.instrument !== undefined && row.instrument.id !== instrumentId) return { outcome: "held", reason: "OTHER_INSTRUMENT" };
        if (row.status === "error") return { outcome: "held", reason: "UNREADABLE" };
        if (row.status === "unchanged") return { outcome: "unchanged", reason: null };
        if (row.replacesSource !== null && row.replacesSource !== row.normalized.source) return { outcome: "held", reason: "OTHER_SOURCE" };
        if (row.status === "warning") return { outcome: "held", reason: row.warnings.includes("unusual_change") ? "UNUSUAL_CHANGE" : "WEEKEND" };
        return { outcome: "stored", reason: null };
      });
      const now = new Date();
      await prices.add(judged.filter((_row, index) => outcomes[index]?.outcome === "stored").map((row) => toRecord(row, provider.normalizationVersion, now)));
      return outcomes;
    });
  }

  async previewImport(input: PreviewPriceImport) {
    const rows = await this.readFile(input, this.prices);
    const count = (status: PriceImportRow["status"]) => rows.filter((row) => row.status === status).length;
    return {
      delimiter: input.format.delimiter ?? detectDelimiter(input.content),
      counts: { total: rows.length, valid: count("valid"), warning: count("warning"), unchanged: count("unchanged"), error: count("error") },
      rows: rows.map(({ key, status, issues, instrument, normalized, replaces }): PriceImportRow => ({
        rowNumber: key,
        status,
        issues,
        instrument: instrument === undefined ? null : { id: instrument.id, name: instrument.name, symbol: instrument.symbol },
        date: normalized.asOf && jakartaDateOf(new Date(normalized.asOf)),
        unitPrice: normalized.unitPrice,
        replaces,
      })),
    };
  }

  async commitImport({ skipRows, acceptRows, ...file }: CommitPriceImport, context: Trace) {
    const { instrumentIds, ...result } = await this.prices.withPriceTransaction(context, async (prices) => {
      const rows = await this.readFile(file, prices);
      const [skipped, accepted] = [new Set(skipRows), new Set(acceptRows)];
      const broken = rows.filter(({ key, status }) => accepted.has(key) && status === "error");
      if (broken.length > 0) {
        throw new ApiError(PROBLEM_CODES.validationError, "Baris yang bermasalah tidak bisa disimpan.", broken.slice(0, 100).map(({ key, issues }) => ({
          path: ["body", "acceptRows", key], code: "custom", message: issues[0]?.message ?? "Baris ini bermasalah.",
        })));
      }
      const chosen = rows.filter(({ key, status }) => !skipped.has(key) && (status === "valid" || (status === "warning" && accepted.has(key))));
      const unchangedCount = rows.filter(({ status }) => status === "unchanged").length;
      if (chosen.length === 0 && unchangedCount === 0) throw new ApiError(PROBLEM_CODES.validationError, "Tidak ada baris yang dipilih untuk disimpan.");
      const now = new Date();
      await prices.add(chosen.map((row) => toRecord(row, csvPriceProvider.normalizationVersion, now)));
      const instrumentIds = [...new Set(chosen.flatMap(({ instrument }) => instrument === undefined ? [] : [instrument.id]))];
      return { instrumentIds, storedCount: chosen.length, unchangedCount, skippedCount: rows.length - chosen.length - unchangedCount };
    });
    if (result.storedCount > 0) await this.afterStored({ traceId: context.traceId, instrumentIds });
    return result;
  }

  async history(instrumentId: string, { from, to, versions, cursor, limit }: PriceHistoryQuery) {
    const instrument = await this.prices.findPricedInstrument(instrumentId);
    if (instrument === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen tidak ditemukan.");
    const rows = await this.prices.listHistory(instrument.id, {
      from: from === undefined ? undefined : startOfJakartaDate(from),
      before: to === undefined ? undefined : endOfJakartaDate(to),
      latestOnly: versions === "latest",
      after: cursor === undefined ? undefined : readCursor(cursor),
      // One more than asked for tells whether another page follows.
      limit: limit + 1,
    });
    const actions = toUnitActions(await this.prices.listCorporateActions([instrument.id]));
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map((row) => mapSnapshot(row, actions)),
      pageInfo: {
        nextCursor: last === undefined ? null : encodeCursor([last.asOf.toISOString(), last.receivedAt.toISOString(), last.id]),
        hasNextPage: last !== undefined,
      },
    };
  }

  private async readFile({ content, source, instrumentId, format }: PreviewPriceImport, prices: PriceRepository) {
    try {
      return await this.judge(await this.collect(csvPriceProvider, await csvPriceProvider.fetch({ content, source, instrumentId: instrumentId ?? null, format }), prices), prices);
    } catch (error) {
      if (!(error instanceof ProviderRequestError)) throw error;
      throw new ApiError(PROBLEM_CODES.validationError, error.message, error.problems.map(({ field, message }) => ({
        path: field === null ? ["body", "content"] : ["body", "format", "columns", field], code: "custom", message,
      })));
    }
  }

  private async collect<Request>(provider: PriceProvider<Request>, records: readonly RawPrice[], prices: PriceRepository): Promise<Incoming[]> {
    const catalog = await prices.listPricedInstruments();
    const byId = new Map(catalog.map((instrument) => [instrument.id, instrument]));
    const byName = new InstrumentIndex(catalog);
    // An ID of an instrument that was merged still names the one that replaced it.
    const find = async ({ id, symbol, name }: NormalizedPrice["instrument"]) =>
      id === null ? byName.find({ symbol, name }) : byId.get(id) ?? await prices.findPricedInstrument(id);
    const incoming: Incoming[] = [];
    for (const [index, raw] of records.entries()) {
      const normalized = provider.normalize(raw);
      const instrument = await find(normalized.instrument);
      incoming.push({ key: provider === csvPriceProvider as unknown ? rowNumberOf(raw.payload) : index, raw, normalized, instrument });
    }
    return incoming;
  }

  /** Compares prices with what is stored and with each other. Stores nothing. */
  private async judge(incoming: Incoming[], prices: PriceRepository): Promise<Judged[]> {
    const ids = [...new Set(incoming.flatMap(({ instrument }) => instrument === undefined ? [] : [instrument.id]))];
    const current = new Map<string, PriceRow>();
    const versions = new Map<string, number>();
    const known = new Map<string, Map<string, DatedPrice>>(ids.map((id) => [id, new Map()]));
    for (const row of await prices.listAll(ids)) {
      current.set(momentKey(row.instrumentId, row.asOf), row);
      const inSource = momentKey(row.instrumentId, row.asOf, row.source);
      versions.set(inSource, Math.max(versions.get(inSource) ?? 0, row.version));
      const date = jakartaDateOf(row.asOf);
      known.get(row.instrumentId)?.set(date, { date, unitPrice: row.unitPrice });
    }
    // Before the first recorded price, what the user paid is the best comparison.
    for (const { instrumentId, occurredAt, unitPrice } of await prices.listLastTraded(ids)) {
      const history = known.get(instrumentId);
      const date = jakartaDateOf(occurredAt);
      if (history?.size === 0) history.set(date, { date, unitPrice });
    }

    const actions = toUnitActions(await prices.listCorporateActions(ids));
    const today = jakartaDateOf(new Date());
    const inFile = new Map<string, Incoming>();
    const judged = incoming.map((item): Judged => {
      const { instrument, normalized: { asOf, unitPrice, issues: readIssues, source } } = item;
      const issues: Issue[] = [...readIssues];
      if (instrument === undefined && !issues.some(({ field }) => field === "instrument" || field === null)) issues.push({ field: "instrument", message: "Instrumen ini belum ada di katalog. Tambahkan dulu, atau periksa kode dan namanya." });
      if (asOf !== null && jakartaDateOf(new Date(asOf)) > today) issues.push({ field: "date", message: "Tanggal ini belum terjadi." });
      const result = { ...item, issues, warnings: [], replaces: null, replacesSource: null, version: 1 };
      if (issues.length > 0 || instrument === undefined || asOf === null || unitPrice === null) return { ...result, status: "error" };

      const moment = momentKey(instrument.id, asOf);
      const earlier = inFile.get(moment);
      if (earlier !== undefined) {
        return inUnits(earlier.normalized.unitPrice ?? "0") === inUnits(unitPrice)
          ? { ...result, status: "unchanged", issues: [{ field: null, message: `Sama dengan baris ${earlier.key}.` }] }
          : { ...result, status: "error", issues: [{ field: "unitPrice", message: `Baris ${earlier.key} memberi harga lain untuk tanggal yang sama.` }] };
      }
      inFile.set(moment, item);
      const stored = current.get(moment);
      if (stored !== undefined && inUnits(stored.unitPrice) === inUnits(unitPrice)) return { ...result, status: "unchanged" };
      return { ...result, status: "valid", replaces: stored === undefined ? null : canonical(stored.unitPrice), replacesSource: stored?.source ?? null, version: (versions.get(momentKey(instrument.id, asOf, source)) ?? 0) + 1 };
    });

    for (const id of ids) {
      const own = judged.filter(({ instrument, status }) => instrument?.id === id && status === "valid");
      const assessments = assessPrices(own[0]?.instrument?.assetClass ?? "", [...known.get(id)?.values() ?? []], own.map(({ key, normalized }) => ({
        key, date: jakartaDateOf(new Date(normalized.asOf ?? 0)), unitPrice: normalized.unitPrice ?? "0",
      })), actions.filter(({ instrumentId }) => instrumentId === id));
      for (const row of own) {
        const assessment = assessments.get(row.key);
        if (assessment === undefined || assessment.warnings.length === 0) continue;
        row.status = "warning";
        row.warnings = assessment.warnings;
        row.issues = assessment.warnings.map((warning) => describeWarning(warning, assessment, row.instrument?.assetClass));
      }
    }
    return judged;
  }
}

function toRecord({ instrument, normalized, raw, warnings, version }: Judged, normalizationVersion: string, receivedAt: Date): PriceRecord {
  if (instrument === undefined || normalized.asOf === null || normalized.unitPrice === null) throw new Error("Only a complete price can be stored");
  return {
    instrumentId: instrument.id,
    asOf: new Date(normalized.asOf),
    unitPrice: normalized.unitPrice,
    source: normalized.source,
    sourceRecordId: raw.recordId,
    qualityStatus: warnings.length === 0 ? "valid" : "warning",
    qualityIssues: [...warnings],
    version,
    receivedAt,
    rawPayload: raw.payload,
    normalizedValues: { unitPrice: normalized.unitPrice, currency: "IDR" },
    normalizationVersion,
  };
}

const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
function readCursor(cursor: string): PricePosition {
  const [asOf = "", receivedAt = "", id = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || ![asOf, receivedAt].every((moment) => MOMENT.test(moment) && !Number.isNaN(Date.parse(moment))) || !z.uuid().safeParse(id).success) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return { asOf: new Date(asOf), receivedAt: new Date(receivedAt), id };
}

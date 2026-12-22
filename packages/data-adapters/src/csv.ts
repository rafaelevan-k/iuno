import { DATE_FORMATS, findExtraCells, jakartaDayOf, locateColumns, NUMBER_FORMATS, readCsvTable, readDate, type CsvDelimiter, type DateFormat, type NumberFormat } from "@iuno/domain/imports";
import { z } from "zod";

import { readPrice } from "./manual.js";
import { ALL_ASSET_CLASSES, ProviderRequestError, type NormalizedPrice, type PriceProvider } from "./provider.js";

export const PRICE_CSV_FIELDS = ["date", "unitPrice", "instrumentSymbol", "instrumentName"] as const;
export type PriceCsvField = (typeof PRICE_CSV_FIELDS)[number];

export type CsvPriceRequest = Readonly<{
  content: string;
  source: string;
  /** For a file that is about one instrument and does not name it. */
  instrumentId: string | null;
  format: Readonly<{
    delimiter?: CsvDelimiter | undefined;
    numberFormat: NumberFormat;
    dateFormat: DateFormat;
    /** The header of the column that holds each field. */
    columns: Readonly<Partial<Record<PriceCsvField, string>>>;
  }>;
}>;

const text = z.string().catch("");
const PayloadSchema = z.object({
  rowNumber: z.number().int().positive().catch(1),
  problem: z.string().nullable().catch(null),
  instrumentId: z.string().nullable().catch(null),
  cells: z.object({ date: text, unitPrice: text, instrumentSymbol: text, instrumentName: text }).catch({ date: "", unitPrice: "", instrumentSymbol: "", instrumentName: "" }),
  numberFormat: z.enum(NUMBER_FORMATS).catch("id"),
  dateFormat: z.enum(DATE_FORMATS).catch("YYYY-MM-DD"),
  source: text,
});

/** The place of a price in its file, which `fetch` keeps in the payload. */
export const rowNumberOf = (payload: Readonly<Record<string, unknown>>): number => PayloadSchema.shape.rowNumber.parse(payload.rowNumber);

/** Prices from a file, one per row. */
export const csvPriceProvider: PriceProvider<CsvPriceRequest> = {
  name: "csv",
  normalizationVersion: "csv@1",
  capabilities: { automatic: false, assetClasses: ALL_ASSET_CLASSES },

  async fetch({ content, source, instrumentId, format }) {
    const table = readCsvTable(content, format.delimiter);
    if (table.problem !== undefined) throw new ProviderRequestError([{ field: null, message: table.problem }]);
    const located = locateColumns(table.headers, format.columns, PRICE_CSV_FIELDS);
    const problems: { field: string | null; message: string }[] = [...located.problems];
    if (format.columns.date === undefined) problems.push({ field: "date", message: "Pilih kolom untuk Tanggal." });
    if (format.columns.unitPrice === undefined) problems.push({ field: "unitPrice", message: "Pilih kolom untuk Harga/NAB." });
    if (instrumentId === null && format.columns.instrumentSymbol === undefined && format.columns.instrumentName === undefined) {
      problems.push({ field: "instrumentName", message: "Pilih kolom untuk kode atau nama instrumen, atau impor dari halaman instrumennya." });
    }
    if (problems.length === 0 && table.rows.length === 0) problems.push({ field: null, message: "File ini hanya berisi judul kolom, belum ada harga." });
    if (problems.length > 0) throw new ProviderRequestError(problems);

    return table.rows.map((row) => ({
      recordId: null,
      payload: {
        rowNumber: row.rowNumber,
        problem: findExtraCells(row, table.headers.length),
        instrumentId,
        cells: Object.fromEntries(PRICE_CSV_FIELDS.map((field) => [field, row.cells[located.places.get(field) ?? -1] ?? ""])),
        numberFormat: format.numberFormat,
        dateFormat: format.dateFormat,
        source,
      },
    }));
  },

  normalize({ payload }) {
    const { problem, instrumentId, cells, numberFormat, dateFormat, source } = PayloadSchema.parse(payload);
    const issues: NormalizedPrice["issues"][number][] = [];
    const instrument = { id: instrumentId, symbol: cells.instrumentSymbol || null, name: cells.instrumentName || null };
    const publisher = source.trim() || "Tidak disebutkan";
    if (problem !== null) return { instrument, asOf: null, unitPrice: null, source: publisher, issues: [{ field: null, message: problem }] };

    const moment = cells.date === "" ? { problem: "Tanggal kosong." } : readDate(cells.date, dateFormat);
    const price = readPrice(cells.unitPrice, numberFormat);
    if (Object.values(instrument).every((value) => value === null)) issues.push({ field: "instrument", message: "Kode atau nama instrumen kosong." });
    if (moment.problem !== undefined) issues.push({ field: "date", message: moment.problem });
    if (price.problem !== undefined) issues.push({ field: "unitPrice", message: price.problem });
    return {
      instrument,
      // A closing price or NAV is for a whole day, so a time in the file is dropped.
      asOf: moment.value === undefined ? null : startOfDay(moment.value.occurredAt),
      unitPrice: price.value ?? null,
      source: publisher,
      issues,
    };
  },
};

function startOfDay(occurredAt: string): string {
  const day = readDate(jakartaDayOf(occurredAt), "YYYY-MM-DD");
  return day.value?.occurredAt ?? occurredAt;
}

import { z } from "zod";

import { MAX_IMPORT_BYTES } from "./imports.js";
import { isWithinBytes } from "./internal/bytes.js";
import { createCursorPageSchema, CursorPaginationQuerySchema, UnitPriceSchema } from "./schemas.js";

const SourceSchema = z.string().trim().min(2).max(200);
const PositivePriceSchema = UnitPriceSchema.refine((value) => /[1-9]/.test(value), "Harga harus lebih dari nol.");

/** Why a price needs a second look: far from its neighbours, or on a day without trading. */
export const PriceWarningSchema = z.enum(["unusual_change", "weekend"]);
export type PriceWarning = z.infer<typeof PriceWarningSchema>;

export const RecordPriceSchema = z.strictObject({
  instrumentId: z.uuid(),
  /** The day in Jakarta that this closing price or NAV is for. */
  date: z.iso.date(),
  unitPrice: PositivePriceSchema,
  source: SourceSchema,
  /** A price that looks wrong is only stored after somebody confirmed it. */
  acceptWarnings: z.boolean().default(false),
});

export type RecordPrice = z.infer<typeof RecordPriceSchema>;

/** One stored price. It never changes; a correction is a new one with a higher version. */
export const PriceSnapshotSchema = z.strictObject({
  id: z.uuid(),
  instrumentId: z.uuid(),
  date: z.iso.date(),
  /** As it was recorded. */
  unitPrice: UnitPriceSchema,
  /** The same price in the units of today, for comparing it with other days. Differs after a split. */
  adjustedUnitPrice: UnitPriceSchema,
  source: z.string(),
  /** Age is not part of it: that depends on when somebody asks. */
  quality: z.enum(["valid", "warning"]),
  warnings: z.array(PriceWarningSchema),
  version: z.number().int().positive(),
  receivedAt: z.iso.datetime({ offset: true }),
});

export type PriceSnapshot = z.infer<typeof PriceSnapshotSchema>;

export const PriceSnapshotPageSchema = createCursorPageSchema(PriceSnapshotSchema);
export type PriceSnapshotPage = z.infer<typeof PriceSnapshotPageSchema>;

export const PriceHistoryQuerySchema = CursorPaginationQuerySchema.extend({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /** `all` also gives the prices that were corrected later. */
  versions: z.enum(["latest", "all"]).default("latest"),
  limit: z.coerce.number().int().min(1).max(500).default(100),
}).refine(({ from, to }) => from === undefined || to === undefined || from <= to, { path: ["to"], message: "The last day is before the first" });

export type PriceHistoryQuery = z.infer<typeof PriceHistoryQuerySchema>;

export const PriceImportFieldSchema = z.enum(["date", "unitPrice", "instrumentSymbol", "instrumentName"]);
export type PriceImportField = z.infer<typeof PriceImportFieldSchema>;

const priceFileShape = {
  /** The text of the CSV file. */
  content: z.string().min(1, "File ini kosong.").refine((text) => isWithinBytes(text, MAX_IMPORT_BYTES), "File ini lebih dari 2 MB. Pecah menjadi beberapa file."),
  source: SourceSchema,
  /** For a file about one instrument that does not name it. */
  instrumentId: z.uuid().optional(),
  format: z.strictObject({
    delimiter: z.enum([";", ",", "\t"]).optional(),
    numberFormat: z.enum(["id", "en"]),
    dateFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]),
    columns: z.partialRecord(PriceImportFieldSchema, z.string().trim().min(1).max(200)),
  }),
};

export const PreviewPriceImportSchema = z.strictObject(priceFileShape);
export type PreviewPriceImport = z.infer<typeof PreviewPriceImportSchema>;

const RowNumbersSchema = z.array(z.number().int().positive()).max(5_000).default([]);

/** The same file again, because a preview is not stored. */
export const CommitPriceImportSchema = z.strictObject({
  ...priceFileShape,
  /** Usable rows to leave out. */
  skipRows: RowNumbersSchema,
  /** Rows with a warning to store anyway. The others are left out. */
  acceptRows: RowNumbersSchema,
});

export type CommitPriceImport = z.infer<typeof CommitPriceImportSchema>;

const CountSchema = z.number().int().nonnegative();

export const PriceImportRowSchema = z.strictObject({
  rowNumber: z.number().int().positive(),
  /** `unchanged` means that Iuno already has exactly this price. */
  status: z.enum(["valid", "warning", "unchanged", "error"]),
  issues: z.array(z.strictObject({ field: z.enum(["instrument", "date", "unitPrice"]).nullable(), message: z.string().min(1) })),
  instrument: z.strictObject({ id: z.uuid(), name: z.string(), symbol: z.string().nullable() }).nullable(),
  date: z.iso.date().nullable(),
  unitPrice: UnitPriceSchema.nullable(),
  /** The price of that day which this one replaces. */
  replaces: UnitPriceSchema.nullable(),
});

export type PriceImportRow = z.infer<typeof PriceImportRowSchema>;

export const PriceImportPreviewSchema = z.strictObject({
  delimiter: z.enum([";", ",", "\t"]),
  counts: z.strictObject({ total: CountSchema, valid: CountSchema, warning: CountSchema, unchanged: CountSchema, error: CountSchema }),
  rows: z.array(PriceImportRowSchema),
});

export type PriceImportPreview = z.infer<typeof PriceImportPreviewSchema>;

export const PriceImportResultSchema = z.strictObject({ storedCount: CountSchema, unchangedCount: CountSchema, skippedCount: CountSchema });
export type PriceImportResult = z.infer<typeof PriceImportResultSchema>;

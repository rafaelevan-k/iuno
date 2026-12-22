import { z } from "zod";

import {
  AssetClassSchema,
  createCursorPageSchema,
  CursorPaginationQuerySchema,
  PortfolioTransactionTypeSchema,
} from "./schemas.js";

export const MAX_IMPORT_BYTES = 2 * 1_024 * 1_024;
export const MAX_IMPORT_PAGE_SIZE = 500;

export const ImportFieldSchema = z.enum([
  "date",
  "type",
  "instrumentName",
  "instrumentSymbol",
  "assetClass",
  "issuer",
  "quantity",
  "unitPrice",
  "grossAmount",
  "feeAmount",
  "taxAmount",
  "notes",
  "externalReference",
]);

export type ImportField = z.infer<typeof ImportFieldSchema>;

export const ImportFormatSchema = z.strictObject({
  /** Found by looking at the header when it is left out. */
  delimiter: z.enum([";", ",", "\t"]).optional(),
  /** How to read 1.234: a thousand ("id") or a fraction ("en"). Only matters for numbers that can be read both ways. */
  numberFormat: z.enum(["id", "en"]),
  /** Always chosen by the user, because 03/04 is a valid date in two ways. */
  dateFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]),
  /** The header of the column that holds each field. */
  columns: z.partialRecord(ImportFieldSchema, z.string().trim().min(1).max(200)),
});

export type ImportFormat = z.infer<typeof ImportFormatSchema>;

/** Without counting on a runtime API, because this also runs in the browser. */
function isWithinBytes(text: string, maximum: number) {
  if (text.length > maximum) return false;
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes <= maximum;
}

export const PreviewImportSchema = z.strictObject({
  fileName: z.string().trim().min(1).max(200),
  /** The text of the CSV file. */
  content: z.string().min(1, "File ini kosong.").refine((text) => isWithinBytes(text, MAX_IMPORT_BYTES), "File ini lebih dari 2 MB. Pecah menjadi beberapa file."),
  format: ImportFormatSchema,
});

export type PreviewImport = z.infer<typeof PreviewImportSchema>;

const InstantSchema = z.iso.datetime({ offset: true });
const CountSchema = z.number().int().nonnegative();

export const ImportBatchSchema = z.strictObject({
  id: z.uuid(),
  fileName: z.string(),
  status: z.enum(["previewed", "committed", "rolled_back"]),
  format: ImportFormatSchema,
  /** What the preview found. */
  counts: z.strictObject({ total: CountSchema, valid: CountSchema, duplicate: CountSchema, error: CountSchema }),
  /** How many transactions were added; null before that. */
  importedCount: CountSchema.nullable(),
  createdAt: InstantSchema,
  /** When an unused preview disappears; null once it was committed. */
  expiresAt: InstantSchema.nullable(),
  committedAt: InstantSchema.nullable(),
  rolledBackAt: InstantSchema.nullable(),
});

export type ImportBatch = z.infer<typeof ImportBatchSchema>;

/** Imports that were committed, also when they were taken back later. */
export const ImportBatchPageSchema = createCursorPageSchema(ImportBatchSchema);
export type ImportBatchPage = z.infer<typeof ImportBatchPageSchema>;

const RowNumbersSchema = z.array(z.number().int().positive()).max(5_000).default([]);

export const CommitImportSchema = z.strictObject({
  importId: z.uuid(),
  /** Valid rows to leave out. */
  skipRows: RowNumbersSchema,
  /** Suspected duplicates to add anyway. The others are left out. */
  includeDuplicates: RowNumbersSchema,
});

export type CommitImport = z.infer<typeof CommitImportSchema>;

export const ImportRowStatusSchema = z.enum(["valid", "duplicate", "error"]);
export type ImportRowStatus = z.infer<typeof ImportRowStatusSchema>;

export const ImportRowSchema = z.strictObject({
  /** As a spreadsheet counts them, so the first transaction is usually in row 2. */
  rowNumber: z.number().int().positive(),
  status: ImportRowStatusSchema,
  /** `field` is null when the message is about the whole row. */
  issues: z.array(z.strictObject({ field: ImportFieldSchema.nullable(), message: z.string().min(1) })),
  /** The ledger entry or the earlier row that this seems to repeat. */
  duplicateOf: z.union([z.strictObject({ transactionId: z.uuid() }), z.strictObject({ rowNumber: z.number().int().positive() })]).nullable(),
  /** How the row was understood; null when a cell could not be read. */
  transaction: z.strictObject({
    type: PortfolioTransactionTypeSchema,
    occurredAt: InstantSchema,
    /** False when the file only has a date, which counts as midnight in Jakarta. */
    hasTime: z.boolean(),
    /** `id` is null for an instrument that the import would add. */
    instrument: z.strictObject({ id: z.uuid().nullable(), name: z.string(), symbol: z.string().nullable(), assetClass: AssetClassSchema, issuer: z.string().nullable() }).nullable(),
    quantity: z.string().nullable(),
    unitPrice: z.string().nullable(),
    grossAmount: z.string(),
    /** The figure that was missing and worked out from the other two. */
    calculated: z.enum(["quantity", "unitPrice", "grossAmount"]).nullable(),
    feeAmount: z.string(),
    taxAmount: z.string(),
    notes: z.string().nullable(),
    externalReference: z.string().nullable(),
  }).nullable(),
});

export type ImportRow = z.infer<typeof ImportRowSchema>;

export const ImportRowPageSchema = createCursorPageSchema(ImportRowSchema);
export type ImportRowPage = z.infer<typeof ImportRowPageSchema>;

export const ImportParamsSchema = z.strictObject({ importId: z.uuid() });

export const ImportRowQuerySchema = CursorPaginationQuerySchema.extend({
  status: ImportRowStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(MAX_IMPORT_PAGE_SIZE).default(100),
});

export type ImportRowQuery = z.infer<typeof ImportRowQuerySchema>;

/** The format of files from one source, such as a broker, to use again. */
export const SaveImportMappingSchema = z.strictObject({
  source: z.string().trim().min(1).max(80),
  format: ImportFormatSchema,
});

export type SaveImportMapping = z.infer<typeof SaveImportMappingSchema>;

export const ImportMappingSchema = SaveImportMappingSchema.extend({ id: z.uuid(), updatedAt: InstantSchema });
export type ImportMapping = z.infer<typeof ImportMappingSchema>;

export const ImportMappingListSchema = z.strictObject({ items: z.array(ImportMappingSchema) });
export type ImportMappingList = z.infer<typeof ImportMappingListSchema>;

export const ImportMappingParamsSchema = z.strictObject({ mappingId: z.uuid() });

import {
  PROBLEM_CODES,
  type ImportBatch,
  type ImportFormat,
  type ImportMapping,
  type ImportRow,
  type ImportRowPage,
  type ImportRowQuery,
  type PreviewImport,
  type SaveImportMapping,
} from "@iuno/contracts";
import type {
  ImportBatchRow,
  ImportMappingRow,
  ImportRepository,
  ImportRowRecord,
  PortfolioRepository,
  PortfolioTransactionRow,
} from "@iuno/db";
import { planImport, readImportFile, type LedgerEntry, type PlannedRow } from "@iuno/domain/imports";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";

type Trace = Pick<MutationContext, "traceId">;

const mapBatch = (row: ImportBatchRow): ImportBatch => ({
  id: row.id,
  fileName: row.fileName,
  status: row.status as ImportBatch["status"],
  format: row.format as ImportFormat,
  counts: { total: row.totalCount, valid: row.validCount, duplicate: row.duplicateCount, error: row.errorCount },
  importedCount: row.importedCount,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt?.toISOString() ?? null,
  committedAt: row.committedAt?.toISOString() ?? null,
  rolledBackAt: row.rolledBackAt?.toISOString() ?? null,
});

const mapMapping = ({ id, source, format, updatedAt }: ImportMappingRow): ImportMapping => ({
  id,
  source,
  format: format as ImportFormat,
  updatedAt: updatedAt.toISOString(),
});

const asLedgerEntry = (row: PortfolioTransactionRow): LedgerEntry => ({
  id: row.id,
  type: row.type as LedgerEntry["type"],
  instrumentId: row.instrument?.id ?? null,
  occurredAt: row.occurredAt.toISOString(),
  quantity: row.quantity,
  grossAmount: row.grossAmount,
  externalReference: row.externalReference,
});

export interface ImportOperations {
  preview(input: PreviewImport, context: Trace): Promise<ImportBatch>;
  getBatch(id: string): Promise<ImportBatch>;
  listRows(id: string, query: ImportRowQuery): Promise<ImportRowPage>;
  listMappings(): Promise<ImportMapping[]>;
  saveMapping(input: SaveImportMapping, context: Trace): Promise<ImportMapping>;
  deleteMapping(id: string, context: Trace): Promise<void>;
}

export class ImportService implements ImportOperations {
  constructor(
    private readonly imports: ImportRepository,
    private readonly ledger: Pick<PortfolioRepository, "listInstruments" | "listActiveLedger">,
  ) {}

  async preview({ fileName, content, format }: PreviewImport, context: Trace) {
    const file = readImportFile(content, format);
    if (file.problems) {
      throw new ApiError(PROBLEM_CODES.validationError, file.problems[0]?.message, file.problems.map(({ field, message }) => ({
        path: field === null ? ["body", "content"] : ["body", "format", "columns", field],
        code: "custom",
        message,
      })));
    }
    const rows = planImport({
      rows: file.rows,
      catalog: await this.ledger.listInstruments(),
      ledger: (await this.ledger.listActiveLedger()).map(asLedgerEntry),
      now: new Date(),
    });
    const count = (status: PlannedRow["status"]) => rows.filter((row) => row.status === status).length;
    return mapBatch(await this.imports.createPreview(context, {
      fileName,
      format: { ...format, delimiter: file.delimiter },
      totalCount: rows.length,
      validCount: count("valid"),
      duplicateCount: count("duplicate"),
      errorCount: count("error"),
    }, rows.map((row): ImportRowRecord => ({ ...row, issues: [...row.issues] }))));
  }

  async getBatch(id: string) {
    return mapBatch(await this.findBatch(id));
  }

  private async findBatch(id: string): Promise<ImportBatchRow> {
    const batch = await this.imports.getBatch(id);
    if (batch === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Impor tidak ditemukan, atau pratinjaunya sudah lewat 24 jam. Unggah lagi filenya.");
    return batch;
  }

  async listRows(id: string, { status, cursor, limit }: ImportRowQuery) {
    await this.findBatch(id);
    const rows = await this.imports.listRows(id, {
      status,
      afterRow: cursor === undefined ? undefined : readRowCursor(cursor),
      // One more than asked for tells whether another page follows.
      limit: limit + 1,
    });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      // Written by `preview` and never changed, so its shape is known.
      items: shown as ImportRow[],
      pageInfo: { nextCursor: last === undefined ? null : encodeCursor([String(last.rowNumber)]), hasNextPage: last !== undefined },
    };
  }

  async listMappings() {
    return (await this.imports.listMappings()).map(mapMapping);
  }

  async saveMapping(input: SaveImportMapping, context: Trace) {
    return mapMapping(await this.imports.saveMapping(context, input));
  }

  async deleteMapping(id: string, context: Trace) {
    if (!(await this.imports.deleteMapping(context, id))) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Pemetaan kolom ini tidak ditemukan.");
  }
}

function readRowCursor(cursor: string): number {
  const [rowNumber = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || !/^[1-9]\d{0,8}$/.test(rowNumber)) throw new ApiError(PROBLEM_CODES.invalidCursor);
  return Number(rowNumber);
}

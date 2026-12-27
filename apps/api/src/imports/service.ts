import { randomUUID } from "node:crypto";

import {
  PROBLEM_CODES,
  type CommitImport,
  type CursorPaginationQuery,
  type ImportBatch,
  type ImportBatchPage,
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
import { parseDecimal } from "@iuno/domain/decimal";
import {
  planImport,
  readImportFile,
  type ImportRow as ReadableRow,
  type LedgerEntry,
  type PlannedInstrument,
  type PlannedRow,
} from "@iuno/domain/imports";
import { findUncoveredSales, QUANTITY_FRACTION_DIGITS, wordsOf, type UnitMovement } from "@iuno/domain/portfolio";

import { z } from "zod";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { toUnitActions } from "../instruments/corporate-actions.js";
import { deriveCashAmount } from "../portfolio/service.js";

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

const SIDES: Partial<Record<string, UnitMovement["side"]>> = { buy: "buy", subscription: "buy", sell: "sell", redemption: "sell" };

function asMovement(row: PortfolioTransactionRow): UnitMovement[] {
  const side = SIDES[row.type];
  if (side === undefined || row.instrument === null || row.quantity === null) return [];
  return [{ id: row.id, side, instrumentId: row.instrument.id, quantityMicros: parseDecimal(row.quantity, QUANTITY_FRACTION_DIGITS), occurredAt: row.occurredAt.toISOString() }];
}

const dayFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const describe = (row: PortfolioTransactionRow) => `${row.instrument?.name ?? "Transaksi"}, ${dayFormat.format(row.occurredAt)}`;

/** Enough to act on; a file can have thousands of rows with the same problem. */
const MAX_REPORTED = 100;

/** `replayed` tells that an earlier request had already done it. */
type ImportChange = { batch: ImportBatch; replayed: boolean };

export interface ImportOperations {
  preview(input: PreviewImport, context: Trace): Promise<ImportBatch>;
  getBatch(id: string): Promise<ImportBatch>;
  listRows(id: string, query: ImportRowQuery): Promise<ImportRowPage>;
  commit(input: CommitImport, context: Trace): Promise<ImportChange>;
  rollBack(id: string, context: Trace): Promise<ImportChange>;
  list(query: CursorPaginationQuery): Promise<ImportBatchPage>;
  listMappings(): Promise<ImportMapping[]>;
  saveMapping(input: SaveImportMapping, context: Trace): Promise<ImportMapping>;
  deleteMapping(id: string, context: Trace): Promise<void>;
}

export class ImportService implements ImportOperations {
  constructor(
    private readonly imports: ImportRepository,
    private readonly ledger: Pick<PortfolioRepository, "listInstruments" | "listActiveLedger" | "listCorporateActions">,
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
      actions: toUnitActions(await this.ledger.listCorporateActions()),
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

  private async findBatch(id: string, imports = this.imports): Promise<ImportBatchRow> {
    const batch = await imports.getBatch(id);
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

  async commit({ importId, skipRows, includeDuplicates }: CommitImport, context: Trace) {
    return this.imports.withLedgerTransaction(context, async ({ imports, ledger }) => {
      // Read while holding the lock, so a second commit sees the first one.
      const batch = await this.findBatch(importId, imports);
      if (batch.status === "rolled_back") throw new ApiError(PROBLEM_CODES.portfolioConflict, "Impor ini sudah dibatalkan. Unggah lagi filenya kalau ingin memasukkannya.");
      if (batch.status !== "previewed") return { batch: mapBatch(batch), replayed: true };

      const [skipped, accepted] = [new Set(skipRows), new Set(includeDuplicates)];
      const stored = await imports.listRows(importId);
      const statusOf = new Map(stored.map(({ rowNumber, status }) => [rowNumber, status]));
      const impossible = includeDuplicates.filter((rowNumber) => statusOf.get(rowNumber) !== "duplicate");
      if (impossible.length > 0) throw rowsProblem(PROBLEM_CODES.validationError, "Baris ini bukan dugaan duplikat.", impossible.map((rowNumber) => ({ rowNumber, message: "Baris ini bukan dugaan duplikat." })));
      const selected = stored.filter(({ rowNumber, status }) => !skipped.has(rowNumber) && (status === "valid" || accepted.has(rowNumber)));
      if (selected.length === 0) throw new ApiError(PROBLEM_CODES.validationError, "Tidak ada baris yang dipilih untuk disimpan.");

      const planned = planImport({
        // Written by `preview` and never changed, so its shape is known.
        rows: selected.map(({ rowNumber, transaction }) => ({ rowNumber, issues: [], transaction }) as unknown as ReadableRow),
        catalog: await ledger.listInstruments(),
        ledger: (await ledger.listActiveLedger()).map(asLedgerEntry),
        actions: toUnitActions(await ledger.listCorporateActions()),
        now: new Date(),
        accepted,
      });
      const ready = planned.filter((row) => row.status === "valid");
      if (ready.length < planned.length) {
        throw rowsProblem(PROBLEM_CODES.portfolioConflict, "Sebagian baris tidak bisa disimpan dengan pilihan ini atau dengan catatan terbaru. Belum ada yang disimpan.",
          planned.flatMap(({ rowNumber, status, issues }) => status === "valid" ? [] : [{ rowNumber, message: issues[0]?.message ?? "Transaksi yang sama sudah tercatat." }]));
      }

      const instrumentIds = new Map<PlannedInstrument, string>();
      for (const { transaction: { instrument } } of ready) {
        if (instrument === null || instrument.id !== null || instrumentIds.has(instrument)) continue;
        const { id } = await ledger.ensureManualInstrument({
          externalId: `manual:${wordsOf(instrument.symbol ?? instrument.name).join("-").slice(0, 80)}:${randomUUID()}`,
          assetClass: instrument.assetClass,
          ...(instrument.symbol === null ? {} : { symbol: instrument.symbol }),
          name: instrument.name,
          issuerOrManager: instrument.issuer ?? "Dicatat manual",
        });
        instrumentIds.set(instrument, id);
      }
      await ledger.addImported(importId, ready.map(({ rowNumber, transaction: entry }) => ({
        type: entry.type,
        instrumentId: entry.instrument && (entry.instrument.id ?? instrumentIds.get(entry.instrument) ?? null),
        goalId: null,
        recommendationId: null,
        currency: "IDR",
        quantity: entry.quantity,
        unitPrice: entry.unitPrice,
        grossAmount: entry.grossAmount,
        feeAmount: entry.feeAmount,
        taxAmount: entry.taxAmount,
        cashAmount: deriveCashAmount(entry),
        occurredAt: new Date(entry.occurredAt),
        idempotencyKey: `import:${importId}:${rowNumber}`,
        notes: entry.notes,
        externalReference: entry.externalReference,
      })));
      return { batch: mapBatch(await imports.markCommitted(importId, ready.length)), replayed: false };
    });
  }

  async rollBack(id: string, context: Trace) {
    return this.imports.withLedgerTransaction(context, async ({ imports, ledger }) => {
      const batch = await this.findBatch(id, imports);
      if (batch.status === "previewed") throw new ApiError(PROBLEM_CODES.portfolioConflict, "Impor ini belum disimpan, jadi tidak ada yang perlu dibatalkan.");
      if (batch.status === "rolled_back") return { batch: mapBatch(batch), replayed: true };

      // An entry that was already voided by hand is no longer in the way.
      const own = (await ledger.listImported(id)).filter(({ voidedAt }) => voidedAt === null);
      const ownIds = new Set(own.map((row) => row.id));
      const instrumentIds = [...new Set(own.flatMap(({ instrumentId }) => instrumentId ?? []))];
      // Entries of other instruments can't depend on these units.
      const remaining = (await ledger.listActiveLedgerOf(instrumentIds)).filter((row) => !ownIds.has(row.id));
      const movements = remaining.flatMap(asMovement);
      const uncovered = findUncoveredSales(
        movements.filter(({ side }) => side === "buy"),
        movements.filter(({ side }) => side === "sell"),
        toUnitActions(await ledger.listCorporateActions(instrumentIds)),
      );
      const blockers = [
        ...own.filter(({ version }) => version > 1).map((row) => ({ row, code: "corrected", message: `${describe(row)}: sudah dikoreksi setelah diimpor.` })),
        ...remaining.filter((row) => uncovered.has(row.id)).map((row) => ({ row, code: "needed_later", message: `${describe(row)}: penjualan ini memakai unit dari impor.` })),
      ];
      if (blockers.length > 0) {
        throw new ApiError(PROBLEM_CODES.portfolioConflict, "Impor ini tidak bisa dibatalkan karena transaksi lain bergantung padanya, atau ada yang sudah dikoreksi. Batalkan dulu transaksi yang disebutkan.",
          blockers.slice(0, MAX_REPORTED).map(({ row, code, message }) => ({ path: ["transactions", row.id], code, message })));
      }
      await ledger.voidImported(id);
      return { batch: mapBatch(await imports.markRolledBack(id)), replayed: false };
    });
  }

  async list({ cursor, limit }: CursorPaginationQuery) {
    // One more than asked for tells whether another page follows.
    const rows = await this.imports.listCommitted({ after: cursor === undefined ? undefined : readBatchCursor(cursor), limit: limit + 1 });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map(mapBatch),
      pageInfo: { nextCursor: last?.committedAt ? encodeCursor([last.committedAt.toISOString(), last.id]) : null, hasNextPage: last !== undefined },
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

function rowsProblem(code: typeof PROBLEM_CODES.validationError | typeof PROBLEM_CODES.portfolioConflict, detail: string, rows: { rowNumber: number; message: string }[]) {
  return new ApiError(code, detail, rows.slice(0, MAX_REPORTED).map(({ rowNumber, message }) => ({ path: ["body", "rows", rowNumber], code: "custom", message })));
}

function readBatchCursor(cursor: string): { committedAt: Date; id: string } {
  const [committedAt = "", id = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(committedAt) || Number.isNaN(Date.parse(committedAt)) || !z.uuid().safeParse(id).success) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return { committedAt: new Date(committedAt), id };
}

function readRowCursor(cursor: string): number {
  const [rowNumber = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || !/^[1-9]\d{0,8}$/.test(rowNumber)) throw new ApiError(PROBLEM_CODES.invalidCursor);
  return Number(rowNumber);
}

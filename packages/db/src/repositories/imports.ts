import { and, asc, desc, eq, gt, isNotNull, lte, or, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { importBatches, importMappings, importRows } from "../schema/core.js";
import { withLockedUserTransaction, withUserTransaction } from "../transaction.js";
import { PortfolioRepository } from "./portfolio.js";

export type ImportBatchRow = typeof importBatches.$inferSelect;
export type ImportRowRecord = Omit<typeof importRows.$inferSelect, "batchId">;
export type ImportMappingRow = Pick<typeof importMappings.$inferSelect, "id" | "source" | "format" | "updatedAt">;

export type ImportPreviewRecord = Pick<ImportBatchRow, "fileName" | "format" | "totalCount" | "validCount" | "duplicateCount" | "errorCount">;

/** The driver allows 65,535 values in one statement. */
const ROWS_PER_INSERT = 1_000;

/** Unused previews contain financial data and are not worth keeping for longer. */
const PREVIEW_LIFETIME = sql`now() + interval '24 hours'`;

export class ImportRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write on an import while no other change to the ledger can run. */
  withLedgerTransaction<Result>(
    context: { traceId: string },
    work: (scope: { imports: ImportRepository; ledger: PortfolioRepository }) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", ...context }, "ledger", (transaction) => work({
      imports: new ImportRepository(transaction, this.ownerUserId),
      ledger: new PortfolioRepository(transaction, this.ownerUserId),
    }));
  }

  /** Keeps what a preview found. This never touches the ledger. */
  createPreview(context: { traceId: string }, batch: ImportPreviewRecord, rows: readonly ImportRowRecord[]): Promise<ImportBatchRow> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", ...context }, async (transaction) => {
      const [created] = await transaction
        .insert(importBatches)
        .values({ ...batch, userId: this.ownerUserId, expiresAt: PREVIEW_LIFETIME })
        .returning();
      if (created === undefined) throw new Error("The preview was stored without a readable record");
      for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
        await transaction.insert(importRows).values(rows.slice(start, start + ROWS_PER_INSERT).map((row) => ({ ...row, batchId: created.id })));
      }
      return created;
    });
  }

  /** An expired preview is gone, also when it was not deleted yet. */
  async getBatch(id: string): Promise<ImportBatchRow | undefined> {
    const [batch] = await this.db
      .select()
      .from(importBatches)
      .where(and(
        eq(importBatches.id, id),
        eq(importBatches.userId, this.ownerUserId),
        or(sql`${importBatches.expiresAt} is null`, gt(importBatches.expiresAt, sql`now()`)),
      ));
    return batch;
  }

  /** Imports that reached the ledger, the latest first. */
  async listCommitted({ after, limit }: { after?: { committedAt: Date; id: string } | undefined; limit: number }): Promise<ImportBatchRow[]> {
    return this.db
      .select()
      .from(importBatches)
      .where(and(
        eq(importBatches.userId, this.ownerUserId),
        isNotNull(importBatches.committedAt),
        after && sql`(${importBatches.committedAt}, ${importBatches.id}) < (${after.committedAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(importBatches.committedAt), desc(importBatches.id))
      .limit(limit);
  }

  /** From here on the ledger has the rows, so the copies are deleted. */
  async markCommitted(id: string, importedCount: number): Promise<ImportBatchRow> {
    await this.db.delete(importRows).where(eq(importRows.batchId, id));
    return this.change(id, "previewed", { status: "committed", importedCount, committedAt: new Date(), expiresAt: null });
  }

  async markRolledBack(id: string): Promise<ImportBatchRow> {
    return this.change(id, "committed", { status: "rolled_back", rolledBackAt: new Date() });
  }

  private async change(id: string, from: string, values: Partial<ImportBatchRow>): Promise<ImportBatchRow> {
    const [batch] = await this.db
      .update(importBatches)
      .set(values)
      .where(and(eq(importBatches.id, id), eq(importBatches.userId, this.ownerUserId), eq(importBatches.status, from)))
      .returning();
    if (batch === undefined) throw new Error("The import changed while it was locked");
    return batch;
  }

  /** In the order of the file. Read the batch first: this does not check its owner. */
  async listRows(batchId: string, { status, afterRow = 0, limit }: { status?: string | undefined; afterRow?: number | undefined; limit?: number } = {}): Promise<ImportRowRecord[]> {
    const query = this.db
      .select({
        rowNumber: importRows.rowNumber,
        status: importRows.status,
        issues: importRows.issues,
        duplicateOf: importRows.duplicateOf,
        transaction: importRows.transaction,
      })
      .from(importRows)
      .where(and(
        eq(importRows.batchId, batchId),
        gt(importRows.rowNumber, afterRow),
        status === undefined ? undefined : eq(importRows.status, status),
      ))
      .orderBy(asc(importRows.rowNumber));
    return limit === undefined ? query : query.limit(limit);
  }

  async listMappings(): Promise<ImportMappingRow[]> {
    return this.db
      .select({ id: importMappings.id, source: importMappings.source, format: importMappings.format, updatedAt: importMappings.updatedAt })
      .from(importMappings)
      .where(eq(importMappings.userId, this.ownerUserId))
      .orderBy(asc(importMappings.source));
  }

  /** A source has one mapping, so saving it again replaces the earlier one. */
  saveMapping(context: { traceId: string }, { source, format }: Pick<ImportMappingRow, "source" | "format">): Promise<ImportMappingRow> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", ...context }, async (transaction) => {
      const [saved] = await transaction
        .insert(importMappings)
        .values({ userId: this.ownerUserId, source, format })
        .onConflictDoUpdate({ target: [importMappings.userId, importMappings.source], set: { format } })
        .returning();
      if (saved === undefined) throw new Error("The mapping was stored without a readable record");
      return { id: saved.id, source: saved.source, format: saved.format, updatedAt: saved.updatedAt };
    });
  }

  deleteMapping(context: { traceId: string }, id: string): Promise<boolean> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", ...context }, async (transaction) => {
      const deleted = await transaction
        .delete(importMappings)
        .where(and(eq(importMappings.id, id), eq(importMappings.userId, this.ownerUserId)))
        .returning({ id: importMappings.id });
      return deleted.length > 0;
    });
  }
}

/** Deletes expired previews of every user and returns how many there were. */
export async function deleteExpiredImportPreviews(db: IunoDatabase): Promise<number> {
  const deleted = await db
    .delete(importBatches)
    .where(lte(importBatches.expiresAt, sql`now()`))
    .returning({ id: importBatches.id });
  return deleted.length;
}

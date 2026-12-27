import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, sql, type SQL } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import {
  auditEvents,
  decisionLogs,
  goals,
  instruments,
  recommendations,
  transactions,
} from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { findActiveCorporateActions } from "./corporate-action-queries.js";
import { lastDecisionFirst } from "./decisions.js";
import { findLatestPrices } from "./price-queries.js";

export type ManualInstrumentRecord = {
  externalId: string;
  assetClass: string;
  symbol?: string;
  name: string;
  issuerOrManager: string;
};

export type TransactionWriteRecord = {
  type: string;
  instrumentId: string | null;
  goalId: string | null;
  recommendationId: string | null;
  currency: string;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
  cashAmount: string;
  occurredAt: Date;
  idempotencyKey: string;
  notes: string | null;
};

export type PortfolioTransactionRow = {
  id: string;
  instrumentId: string | null;
  type: string;
  goalId: string | null;
  recommendationId: string | null;
  currency: string;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
  cashAmount: string;
  occurredAt: Date;
  idempotencyKey: string;
  externalReference: string | null;
  /** The import that added the entry. */
  importBatchId: string | null;
  metadata: Record<string, unknown>;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  voidedAt: Date | null;
  instrument: typeof instruments.$inferSelect | null;
};

/** Place of an entry in the list, which is ordered by these two values. */
export type TransactionPosition = { occurredAt: Date; id: string };

export type TransactionListOptions = {
  status: "active" | "voided" | "all";
  types?: string[] | undefined;
  instrumentId?: string | undefined;
  goalId?: string | undefined;
  recommendationId?: string | undefined;
  /** From this moment on. */
  from?: Date | undefined;
  /** Up to, but not including, this moment. */
  before?: Date | undefined;
  /** Part of the notes, in any letter case. */
  search?: string | undefined;
  after?: TransactionPosition | undefined;
  limit: number;
};

export type TransactionAuditRow = Pick<
  typeof auditEvents.$inferSelect,
  "action" | "actorType" | "occurredAt"
>;

export type GoalTargetRow = Pick<typeof goals.$inferSelect, "targetAmount" | "targetAllocation">;

export type LatestMarketSnapshotRow = {
  id: string;
  instrumentId: string;
  source: string;
  asOf: Date;
  qualityStatus: string;
  unitPrice: string;
};

/** The driver allows 65,535 values in one statement. */
const ENTRIES_PER_INSERT = 1_000;

function joinInstruments(rows: (typeof transactions.$inferSelect)[], found: (typeof instruments.$inferSelect)[]): PortfolioTransactionRow[] {
  const byId = new Map(found.map((instrument) => [instrument.id, instrument]));
  return rows.map((row) => ({ ...row, instrument: row.instrumentId === null ? null : byId.get(row.instrumentId) ?? null }));
}

export class PortfolioRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while no other change to this ledger can run. */
  withLedgerTransaction<Result>(
    context: { traceId: string },
    work: (ledger: PortfolioRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "ledger",
      (transaction) => work(new PortfolioRepository(transaction, this.ownerUserId)),
    );
  }

  /** A transaction can belong to any own goal that is not archived. */
  async isLinkableGoal(goalId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: goals.id })
      .from(goals)
      .where(
        and(
          eq(goals.id, goalId),
          eq(goals.userId, this.ownerUserId),
          ne(goals.status, "archived"),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Undefined when this user has no such recommendation, null when nothing was decided about it. */
  async findLastDecision(recommendationId: string): Promise<string | null | undefined> {
    const [row] = await this.db
      .select({ decision: decisionLogs.decision })
      .from(recommendations)
      .leftJoin(decisionLogs, eq(decisionLogs.recommendationId, recommendations.id))
      .where(and(eq(recommendations.id, recommendationId), eq(recommendations.userId, this.ownerUserId)))
      .orderBy(...lastDecisionFirst)
      .limit(1);
    return row && row.decision;
  }

  /** Also what can no longer be bought, because old entries are about it; what can comes first. */
  async listInstruments() {
    return this.db
      .select()
      .from(instruments)
      .where(isNull(instruments.mergedIntoId))
      .orderBy(desc(sql`${instruments.status} = 'active'`), instruments.name);
  }

  async ensureManualInstrument(input: ManualInstrumentRecord) {
    const inserted = await this.db
      .insert(instruments)
      .values({
        externalId: input.externalId,
        assetClass: input.assetClass,
        symbol: input.symbol ?? null,
        name: input.name,
        issuerOrManager: input.issuerOrManager,
        status: "active",
      })
      .onConflictDoNothing({ target: instruments.externalId })
      .returning();

    const created = inserted[0];
    if (created !== undefined) return created;

    const existing = await this.db
      .select()
      .from(instruments)
      .where(sql`${instruments.id} = (select coalesce(known.merged_into_id, known.id) from ${instruments} as known where known.external_id = ${input.externalId})`)
      .limit(1);

    const record = existing[0];
    if (record === undefined) {
      throw new Error("Instrument upsert completed without a readable record");
    }
    return record;
  }

  /** The instrument to record on: a merged duplicate gives the one that replaced it. */
  async findInstrumentId(id: string): Promise<string | null> {
    const [row] = await this.db
      .select({ id: sql<string>`coalesce(${instruments.mergedIntoId}, ${instruments.id})` })
      .from(instruments)
      .where(eq(instruments.id, id))
      .limit(1);
    return row?.id ?? null;
  }

  /** One part of the ledger, the latest first. */
  async listTransactions(options: TransactionListOptions): Promise<PortfolioTransactionRow[]> {
    const { status, types, instrumentId, goalId, recommendationId, from, before, search, after } = options;
    const rows = await this.selectTransactions()
      .where(
        and(
          eq(transactions.userId, this.ownerUserId),
          status === "active" ? isNull(transactions.voidedAt) : undefined,
          status === "voided" ? isNotNull(transactions.voidedAt) : undefined,
          types && inArray(transactions.type, types),
          instrumentId === undefined ? undefined : eq(transactions.instrumentId, instrumentId),
          goalId === undefined ? undefined : eq(transactions.goalId, goalId),
          recommendationId === undefined ? undefined : eq(transactions.recommendationId, recommendationId),
          from && gte(transactions.occurredAt, from),
          before && lt(transactions.occurredAt, before),
          search === undefined
            ? undefined
            : sql`${transactions.metadata} ->> 'notes' ilike ${`%${search.replace(/[\\%_]/g, "\\$&")}%`}`,
          after && sql`(${transactions.occurredAt}, ${transactions.id}) < (${after.occurredAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
        ),
      )
      .orderBy(desc(transactions.occurredAt), desc(transactions.id))
      .limit(options.limit);

    return rows.map(({ transaction, instrument }) => ({
      ...transaction,
      instrument,
    }));
  }

  /**
   * The complete active ledger, oldest first, optionally as far as `until`.
   * Calculations must never use a limited list.
   */
  async listActiveLedger(until?: Date): Promise<PortfolioTransactionRow[]> {
    const rows = await this.selectActive(until && lte(transactions.occurredAt, until));
    const ids = new Set(rows.flatMap(({ instrumentId }) => instrumentId ?? []));
    // Read once each: thousands of entries are about the same few instruments.
    const found = ids.size === 0 ? [] : await this.db.select().from(instruments).where(inArray(instruments.id, [...ids]));
    return joinInstruments(rows, found);
  }

  /** What the active ledger holds about these instruments, oldest first: all that decides how many units there are. */
  async listActiveLedgerOf(instrumentIds: string[]): Promise<PortfolioTransactionRow[]> {
    if (instrumentIds.length === 0) return [];
    const rows = await this.selectActive(inArray(transactions.instrumentId, instrumentIds));
    return joinInstruments(rows, await this.db.select().from(instruments).where(inArray(instruments.id, instrumentIds)));
  }

  private selectActive(condition: SQL | undefined) {
    return this.db.select().from(transactions)
      .where(and(eq(transactions.userId, this.ownerUserId), isNull(transactions.voidedAt), condition))
      .orderBy(asc(transactions.occurredAt), asc(transactions.createdAt), asc(transactions.id));
  }

  /** Money that was put in up to this moment. */
  listDeposits(until: Date): Promise<Pick<PortfolioTransactionRow, "occurredAt" | "cashAmount">[]> {
    return this.db
      .select({ occurredAt: transactions.occurredAt, cashAmount: transactions.cashAmount })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, this.ownerUserId),
          eq(transactions.type, "cash_deposit"),
          isNull(transactions.voidedAt),
          lte(transactions.occurredAt, until),
        ),
      );
  }

  private selectTransactions() {
    return this.db
      .select({ transaction: transactions, instrument: instruments })
      .from(transactions)
      .leftJoin(instruments, eq(transactions.instrumentId, instruments.id));
  }

  async getTransaction(id: string): Promise<PortfolioTransactionRow | null> {
    const rows = await this.db
      .select({ transaction: transactions, instrument: instruments })
      .from(transactions)
      .leftJoin(instruments, eq(transactions.instrumentId, instruments.id))
      .where(
        and(
          eq(transactions.id, id),
          eq(transactions.userId, this.ownerUserId),
        ),
      )
      .limit(1);

    const row = rows[0];
    return row === undefined ? null : { ...row.transaction, instrument: row.instrument };
  }

  /** Those of these entries that are not cancelled, in no particular order. */
  async listByIds(ids: string[]): Promise<PortfolioTransactionRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.selectTransactions()
      .where(and(inArray(transactions.id, ids), eq(transactions.userId, this.ownerUserId), isNull(transactions.voidedAt)));
    return rows.map(({ transaction, instrument }) => ({ ...transaction, instrument }));
  }

  /** Every recorded change of one entry, oldest first. */
  async listTransactionAudit(id: string): Promise<TransactionAuditRow[]> {
    return this.db
      .select({
        action: auditEvents.action,
        actorType: auditEvents.actorType,
        occurredAt: auditEvents.occurredAt,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, "transactions"),
          eq(auditEvents.entityId, id),
          eq(auditEvents.userId, this.ownerUserId),
        ),
      )
      .orderBy(asc(auditEvents.occurredAt), asc(auditEvents.id));
  }

  /** What the active goals want the portfolio to look like. */
  async listActiveGoalTargets(): Promise<GoalTargetRow[]> {
    return this.db
      .select({ targetAmount: goals.targetAmount, targetAllocation: goals.targetAllocation })
      .from(goals)
      .where(and(eq(goals.userId, this.ownerUserId), eq(goals.status, "active")));
  }

  async findByIdempotencyKey(
    key: string,
  ): Promise<PortfolioTransactionRow | null> {
    const rows = await this.db
      .select({ transaction: transactions, instrument: instruments })
      .from(transactions)
      .leftJoin(instruments, eq(transactions.instrumentId, instruments.id))
      .where(
        and(
          eq(transactions.userId, this.ownerUserId),
          eq(transactions.idempotencyKey, key),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row === undefined ? null : { ...row.transaction, instrument: row.instrument };
  }

  /** The database chooses the ID when it is left out. */
  async createTransaction(input: TransactionWriteRecord, id?: string) {
    const inserted = await this.db
      .insert(transactions)
      .values({
        ...(id === undefined ? {} : { id }),
        userId: this.ownerUserId,
        type: input.type,
        instrumentId: input.instrumentId,
        goalId: input.goalId,
        recommendationId: input.recommendationId,
        currency: input.currency,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        grossAmount: input.grossAmount,
        feeAmount: input.feeAmount,
        taxAmount: input.taxAmount,
        cashAmount: input.cashAmount,
        occurredAt: input.occurredAt,
        idempotencyKey: input.idempotencyKey,
        source: "manual",
        metadata: input.notes === null ? {} : { notes: input.notes },
      })
      .onConflictDoNothing({
        target: [transactions.userId, transactions.idempotencyKey],
      })
      .returning({ id: transactions.id });

    return inserted[0]?.id ?? null;
  }

  /** Adds the rows of one import. Meant for one transaction with its checks. */
  async addImported(importBatchId: string, entries: readonly (TransactionWriteRecord & { externalReference: string | null })[]) {
    for (let start = 0; start < entries.length; start += ENTRIES_PER_INSERT) {
      await this.db.insert(transactions).values(entries.slice(start, start + ENTRIES_PER_INSERT).map(({ notes, ...entry }) => ({
        ...entry,
        userId: this.ownerUserId,
        source: "csv_import",
        importBatchId,
        metadata: notes === null ? {} : { notes },
      })));
    }
  }

  /** Everything that an import added, voided entries included. */
  async listImported(importBatchId: string): Promise<PortfolioTransactionRow[]> {
    const rows = await this.selectTransactions()
      .where(and(eq(transactions.userId, this.ownerUserId), eq(transactions.importBatchId, importBatchId)))
      .orderBy(asc(transactions.occurredAt), asc(transactions.id));
    return rows.map(({ transaction, instrument }) => ({ ...transaction, instrument }));
  }

  async voidImported(importBatchId: string): Promise<void> {
    await this.db
      .update(transactions)
      .set({ voidedAt: new Date(), version: sql`${transactions.version} + 1` })
      .where(and(eq(transactions.userId, this.ownerUserId), eq(transactions.importBatchId, importBatchId), isNull(transactions.voidedAt)));
  }

  async replaceTransaction(id: string, input: TransactionWriteRecord) {
    const updated = await this.db
      .update(transactions)
      .set({
        type: input.type,
        instrumentId: input.instrumentId,
        goalId: input.goalId,
        recommendationId: input.recommendationId,
        currency: input.currency,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        grossAmount: input.grossAmount,
        feeAmount: input.feeAmount,
        taxAmount: input.taxAmount,
        cashAmount: input.cashAmount,
        occurredAt: input.occurredAt,
        metadata: input.notes === null ? {} : { notes: input.notes },
        version: sql`${transactions.version} + 1`,
      })
      .where(
        and(
          eq(transactions.id, id),
          eq(transactions.userId, this.ownerUserId),
          isNull(transactions.voidedAt),
        ),
      )
      .returning({ id: transactions.id });

    return updated.length === 1;
  }

  async voidTransaction(id: string) {
    const updated = await this.db
      .update(transactions)
      .set({ voidedAt: new Date(), version: sql`${transactions.version} + 1` })
      .where(
        and(
          eq(transactions.id, id),
          eq(transactions.userId, this.ownerUserId),
          isNull(transactions.voidedAt),
        ),
      )
      .returning({ id: transactions.id });
    return updated.length === 1;
  }

  /** Splits and the like of these instruments, or of every one. */
  listCorporateActions(instrumentIds?: string[]) {
    return findActiveCorporateActions(this.db, instrumentIds);
  }

  /** See `findLatestPrices`. */
  async getLatestMarketSnapshots(instrumentIds: string[], until?: Date): Promise<LatestMarketSnapshotRow[]> {
    return findLatestPrices(this.db, instrumentIds, until);
  }
}

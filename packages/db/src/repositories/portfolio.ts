import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import {
  goals,
  instruments,
  marketSnapshots,
  transactions,
} from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";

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
  currency: string;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
  cashAmount: string;
  occurredAt: Date;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  voidedAt: Date | null;
  instrument: typeof instruments.$inferSelect | null;
};

export type LatestMarketSnapshotRow = {
  instrumentId: string;
  asOf: Date;
  qualityStatus: string;
  normalizedValues: Record<string, unknown>;
};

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

  async listInstruments() {
    return this.db
      .select()
      .from(instruments)
      .where(eq(instruments.status, "active"))
      .orderBy(instruments.name);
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
        minimumOrder: "0",
        lotSize: "1",
        feeSchedule: {},
        liquidityTerms: {},
        status: "active",
      })
      .onConflictDoNothing({ target: instruments.externalId })
      .returning();

    const created = inserted[0];
    if (created !== undefined) return created;

    const existing = await this.db
      .select()
      .from(instruments)
      .where(eq(instruments.externalId, input.externalId))
      .limit(1);

    const record = existing[0];
    if (record === undefined) {
      throw new Error("Instrument upsert completed without a readable record");
    }
    return record;
  }

  async listTransactions(
    options: { includeVoided: boolean; goalId?: string | undefined; limit: number } = {
      includeVoided: false,
      limit: 100,
    },
  ): Promise<PortfolioTransactionRow[]> {
    const rows = await this.selectTransactions()
      .where(
        and(
          eq(transactions.userId, this.ownerUserId),
          options.includeVoided ? undefined : isNull(transactions.voidedAt),
          options.goalId === undefined ? undefined : eq(transactions.goalId, options.goalId),
        ),
      )
      .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
      .limit(options.limit);

    return rows.map(({ transaction, instrument }) => ({
      ...transaction,
      instrument,
    }));
  }

  /** The complete active ledger. Calculations must never use a limited list. */
  async listActiveLedger(): Promise<PortfolioTransactionRow[]> {
    const rows = await this.selectTransactions()
      .where(
        and(
          eq(transactions.userId, this.ownerUserId),
          isNull(transactions.voidedAt),
        ),
      )
      .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt));

    return rows.map(({ transaction, instrument }) => ({
      ...transaction,
      instrument,
    }));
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

  async createTransaction(input: TransactionWriteRecord) {
    const inserted = await this.db
      .insert(transactions)
      .values({
        userId: this.ownerUserId,
        type: input.type,
        instrumentId: input.instrumentId,
        goalId: input.goalId,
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

  async replaceTransaction(id: string, input: TransactionWriteRecord) {
    const updated = await this.db
      .update(transactions)
      .set({
        type: input.type,
        instrumentId: input.instrumentId,
        goalId: input.goalId,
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

  /** Newest usable snapshot per instrument; invalid data never sets a value. */
  async getLatestMarketSnapshots(
    instrumentIds: string[],
  ): Promise<LatestMarketSnapshotRow[]> {
    if (instrumentIds.length === 0) return [];

    const rows = await this.db
      .select({
        instrumentId: marketSnapshots.instrumentId,
        asOf: marketSnapshots.asOf,
        qualityStatus: marketSnapshots.qualityStatus,
        normalizedValues: marketSnapshots.normalizedValues,
      })
      .from(marketSnapshots)
      .where(
        and(
          inArray(marketSnapshots.instrumentId, instrumentIds),
          ne(marketSnapshots.qualityStatus, "invalid"),
        ),
      )
      .orderBy(desc(marketSnapshots.asOf));

    const seen = new Set<string>();
    return rows.filter((row) => {
      if (seen.has(row.instrumentId)) return false;
      seen.add(row.instrumentId);
      return true;
    });
  }
}

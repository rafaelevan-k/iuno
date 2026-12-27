import {
  PROBLEM_CODES,
  type AssetClass,
  type CreatePortfolioTransaction,
  type CursorPage,
  type IncomeAndCosts,
  type PortfolioHolding,
  type PortfolioInstrument,
  type PortfolioSummary,
  type PortfolioSummaryQuery,
  type PortfolioTransaction,
  type PortfolioTransactionDetail,
  type PortfolioTransactionQuery,
  type PortfolioTransactionType,
  type ReplacePortfolioTransaction,
} from "@iuno/contracts";
import type {
  GoalTargetRow,
  PortfolioRepository,
  PortfolioTransactionRow,
  TransactionAuditRow,
  TransactionPosition,
  TransactionWriteRecord,
} from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import {
  assessDrift,
  calculateAllocationDrift,
  calculateIncomeAndCosts,
  checkGrossAmount,
  findCashShortfall,
} from "@iuno/domain/portfolio";

import type { PriceMaxAge } from "@iuno/domain/prices";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { toUnitActions } from "../instruments/corporate-actions.js";
import { endOfJakartaDate, jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { formatShare, formatUnitPrice, moneyFromMinor, moneyToMinor, parseUnitPrice, quantityFromMicros, quantityToMicros } from "./amounts.js";
import { asCostBasisTransaction, assertSalesCovered } from "./sales-covered.js";
import { valueLedger } from "./value-ledger.js";

const PERCENT_FRACTION_DIGITS = 2;

const canonicalMoney = (value: string) => moneyFromMinor(moneyToMinor(value));
const canonicalUnitPrice = (value: string) =>
  formatUnitPrice(parseUnitPrice(value));
const canonicalQuantity = (value: string) =>
  quantityFromMicros(quantityToMicros(value));

function sameDecimal(
  left: string | null,
  right: string | null,
  parse: (value: string) => bigint,
) {
  if (left === null || right === null) return left === right;
  return parse(left) === parse(right);
}

export function deriveCashAmount(input: {
  type: PortfolioTransactionType;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
}) {
  const gross = moneyToMinor(input.grossAmount);
  const fee = moneyToMinor(input.feeAmount);
  const tax = moneyToMinor(input.taxAmount);

  switch (input.type) {
    case "sell":
    case "redemption":
    case "dividend":
    case "coupon":
      return moneyFromMinor(gross - fee - tax);
    case "cash_deposit":
      return moneyFromMinor(gross);
    case "buy":
    case "subscription":
      return moneyFromMinor(-(gross + fee + tax));
    case "cash_withdrawal":
    case "fee":
    case "tax":
      return moneyFromMinor(-gross);
  }
}

export function mapInstrument(
  row: NonNullable<PortfolioTransactionRow["instrument"]>,
): PortfolioInstrument {
  return {
    id: row.id,
    externalId: row.externalId,
    assetClass: row.assetClass as AssetClass,
    symbol: row.symbol,
    name: row.name,
    issuerOrManager: row.issuerOrManager,
    currency: row.currency,
    status: row.status as PortfolioInstrument["status"],
  };
}

function notesFromMetadata(metadata: Record<string, unknown>) {
  return typeof metadata.notes === "string" ? metadata.notes : null;
}

export function mapTransaction(row: PortfolioTransactionRow): PortfolioTransaction {
  return {
    id: row.id,
    type: row.type as PortfolioTransactionType,
    instrument: row.instrument === null ? null : mapInstrument(row.instrument),
    goalId: row.goalId,
    recommendationId: row.recommendationId,
    currency: row.currency,
    quantity: row.quantity === null ? null : canonicalQuantity(row.quantity),
    unitPrice: row.unitPrice === null ? null : canonicalUnitPrice(row.unitPrice),
    grossAmount: canonicalMoney(row.grossAmount),
    feeAmount: canonicalMoney(row.feeAmount),
    taxAmount: canonicalMoney(row.taxAmount),
    cashAmount: canonicalMoney(row.cashAmount),
    occurredAt: row.occurredAt.toISOString(),
    notes: notesFromMetadata(row.metadata),
    createdAt: row.createdAt.toISOString(),
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
  };
}

function sameWrite(existing: PortfolioTransactionRow, write: TransactionWriteRecord) {
  return (
    existing.type === write.type &&
    existing.instrument?.id === (write.instrumentId ?? undefined) &&
    existing.goalId === write.goalId &&
    existing.recommendationId === write.recommendationId &&
    existing.currency === write.currency &&
    sameDecimal(existing.quantity, write.quantity, quantityToMicros) &&
    sameDecimal(existing.unitPrice, write.unitPrice, parseUnitPrice) &&
    sameDecimal(existing.grossAmount, write.grossAmount, moneyToMinor) &&
    sameDecimal(existing.feeAmount, write.feeAmount, moneyToMinor) &&
    sameDecimal(existing.taxAmount, write.taxAmount, moneyToMinor) &&
    sameDecimal(existing.cashAmount, write.cashAmount, moneyToMinor) &&
    existing.occurredAt.getTime() === write.occurredAt.getTime() &&
    notesFromMetadata(existing.metadata) === write.notes
  );
}

const cursorOf = ({ occurredAt, id }: PortfolioTransactionRow) => encodeCursor([occurredAt.toISOString(), id]);

/** Every entry is written with whole milliseconds, so its time survives the cursor. */
function readCursor(cursor: string): TransactionPosition {
  const [occurredAt = "", id = "", ...rest] = decodeCursor(cursor);
  if (
    rest.length > 0 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(occurredAt)
    || Number.isNaN(Date.parse(occurredAt)) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
  ) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return { occurredAt: new Date(occurredAt), id };
}

function mapHistory(events: TransactionAuditRow[], { voidedAt }: PortfolioTransactionRow): PortfolioTransactionDetail["history"] {
  return events.map(({ action, actorType, occurredAt }, index) => ({
    action: action === "insert" ? "created"
      // A voided entry cannot change again, so its last change is the voiding.
      : voidedAt !== null && index === events.length - 1 ? "voided" : "corrected",
    actor: actorType as PortfolioTransactionDetail["history"][number]["actor"],
    occurredAt: occurredAt.toISOString(),
  }));
}

function sumIncomeAndCosts(rows: PortfolioTransactionRow[]): IncomeAndCosts {
  const { dividendsMinor, couponsMinor, feesMinor, taxesMinor } = calculateIncomeAndCosts(rows.map((row) => ({
    type: row.type as PortfolioTransactionType,
    grossMinor: moneyToMinor(row.grossAmount),
    feeMinor: moneyToMinor(row.feeAmount),
    taxMinor: moneyToMinor(row.taxAmount),
  })));
  return {
    dividends: moneyFromMinor(dividendsMinor),
    coupons: moneyFromMinor(couponsMinor),
    fees: moneyFromMinor(feesMinor),
    taxes: moneyFromMinor(taxesMinor),
  };
}

function summarizeIncomeAndCosts(rows: PortfolioTransactionRow[]): PortfolioSummary["incomeAndCosts"] {
  const groups = new Map<string, { instrument: PortfolioInstrument; own: PortfolioTransactionRow[] }>();
  for (const row of rows) {
    if (row.instrument === null) continue;
    const group = groups.get(row.instrument.id) ?? { instrument: mapInstrument(row.instrument), own: [] };
    groups.set(row.instrument.id, group);
    group.own.push(row);
  }
  return {
    ...sumIncomeAndCosts(rows),
    byInstrument: [...groups.values()]
      .map(({ instrument, own }) => ({ instrument, ...sumIncomeAndCosts(own) }))
      .filter(({ dividends, coupons, fees, taxes }) => [dividends, coupons, fees, taxes].some((amount) => amount !== "0"))
      .sort((left, right) => left.instrument.name.localeCompare(right.instrument.name)),
  };
}

function summarizeCashGap(rows: PortfolioTransactionRow[]): PortfolioSummary["cashIncomplete"] {
  const shortfall = findCashShortfall(rows.map((row) => ({
    date: jakartaDateOf(row.occurredAt),
    cashMinor: moneyToMinor(row.cashAmount),
  })));
  return shortfall && { missingAmount: moneyFromMinor(shortfall.missingMinor), since: shortfall.since };
}

function summarizeDrift(values: ReadonlyMap<AssetClass, bigint>, goals: GoalTargetRow[]): PortfolioSummary["allocationDrift"] {
  const drift = calculateAllocationDrift<AssetClass>({
    // Cash below zero is a gap in the records, not something that is held.
    valuesMinor: new Map([...values].filter(([, value]) => value > 0n)),
    goals: goals.map(({ targetAmount, targetAllocation }) => ({
      targetMinor: moneyToMinor(targetAmount),
      sharesBps: new Map(Object.entries(targetAllocation as Record<AssetClass, string>)
        .map(([assetClass, share]) => [assetClass as AssetClass, parseDecimal(share, PERCENT_FRACTION_DIGITS)])),
    })),
  });
  const assessment = assessDrift(drift);
  if (assessment === null) return null;
  const formatPercent = (bps: bigint) => formatDecimal(bps, PERCENT_FRACTION_DIGITS);
  return {
    goalCount: goals.length,
    maxDriftPercent: formatPercent(assessment.maxDriftBps),
    limitPercent: formatPercent(assessment.limitBps),
    isOverLimit: assessment.isOverLimit,
    items: drift.map(({ assetClass, currentBps, targetBps, driftBps, driftMinor }) => ({
      assetClass,
      percent: formatPercent(currentBps),
      targetPercent: formatPercent(targetBps),
      driftPercent: formatPercent(driftBps),
      driftAmount: moneyFromMinor(driftMinor),
    })),
  };
}

export interface PortfolioOperations {
  listTransactions(query: PortfolioTransactionQuery): Promise<CursorPage<PortfolioTransaction>>;
  getTransaction(id: string): Promise<PortfolioTransactionDetail>;
  getSummary(query?: PortfolioSummaryQuery): Promise<PortfolioSummary>;
  createTransaction(input: CreatePortfolioTransaction, context: MutationContext): Promise<{ transaction: PortfolioTransaction; replayed: boolean }>;
  replaceTransaction(id: string, input: ReplacePortfolioTransaction, context: MutationContext): Promise<PortfolioTransaction>;
  voidTransaction(id: string, context: MutationContext): Promise<void>;
}

type LedgerPort = Pick<
  PortfolioRepository,
  | "isLinkableGoal"
  | "findLastDecision"
  | "ensureManualInstrument"
  | "findInstrumentId"
  | "listTransactions"
  | "listActiveLedger"
  | "listActiveLedgerOf"
  | "listActiveGoalTargets"
  | "getTransaction"
  | "listTransactionAudit"
  | "findByIdempotencyKey"
  | "createTransaction"
  | "replaceTransaction"
  | "voidTransaction"
  | "getLatestMarketSnapshots"
  | "listCorporateActions"
>;

export type PortfolioRepositoryPort = LedgerPort & {
  withLedgerTransaction<Result>(
    context: { traceId: string },
    work: (ledger: LedgerPort) => Promise<Result>,
  ): Promise<Result>;
};

const OVERSOLD = "Jumlah penjualan atau pencairan melebihi unit yang tercatat.";

export class PortfolioService implements PortfolioOperations {
  constructor(
    private readonly repository: PortfolioRepositoryPort,
    private readonly priceMaxAge?: PriceMaxAge,
  ) {}

  async listTransactions({ cursor, limit, type, from, to, ...filter }: PortfolioTransactionQuery) {
    const rows = await this.repository.listTransactions({
      ...filter,
      types: type,
      from: from === undefined ? undefined : startOfJakartaDate(from),
      before: to === undefined ? undefined : endOfJakartaDate(to),
      after: cursor === undefined ? undefined : readCursor(cursor),
      // One more than asked for tells whether another page follows.
      limit: limit + 1,
    });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map(mapTransaction),
      pageInfo: { nextCursor: last === undefined ? null : cursorOf(last), hasNextPage: last !== undefined },
    };
  }

  async getTransaction(id: string) {
    const row = await this.repository.getTransaction(id);
    if (row === null) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Transaksi tidak ditemukan.");
    return { ...mapTransaction(row), history: mapHistory(await this.repository.listTransactionAudit(id), row) };
  }

  private async resolveInstrument(ledger: LedgerPort, input: CreatePortfolioTransaction | ReplacePortfolioTransaction) {
    if (input.instrumentId !== undefined) {
      const id = await ledger.findInstrumentId(input.instrumentId);
      if (id !== null) return id;
      const message = "Instrumen ini tidak ditemukan di katalog.";
      throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", "instrumentId"], code: "custom", message }]);
    }
    if (input.instrument === undefined) return null;
    const instrument = await ledger.ensureManualInstrument({
      externalId: input.instrument.externalId,
      assetClass: input.instrument.assetClass,
      ...(input.instrument.symbol === undefined ? {} : { symbol: input.instrument.symbol }),
      name: input.instrument.name,
      issuerOrManager: input.instrument.issuerOrManager,
    });
    return instrument.id;
  }

  private async assertLinkable(ledger: LedgerPort, goalId: string | null) {
    if (goalId === null || await ledger.isLinkableGoal(goalId)) return;
    const message = "Tujuan ini tidak ditemukan atau sudah diarsipkan.";
    throw new ApiError(PROBLEM_CODES.validationError, message, [
      { path: ["body", "goalId"], code: "custom", message },
    ]);
  }

  private async assertAccepted(ledger: LedgerPort, recommendationId: string | null) {
    if (recommendationId === null) return;
    const decision = await ledger.findLastDecision(recommendationId);
    if (decision === "accept") return;
    const message = decision === undefined ? "Rekomendasi ini tidak ditemukan." : "Terima rekomendasinya dulu, baru tautkan transaksinya.";
    throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", "recommendationId"], code: "custom", message }]);
  }

  private async toWrite(
    ledger: LedgerPort,
    input: CreatePortfolioTransaction | ReplacePortfolioTransaction,
    idempotencyKey: string,
  ): Promise<TransactionWriteRecord> {
    if (input.quantity !== undefined && input.unitPrice !== undefined) {
      const check = checkGrossAmount({
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        grossAmount: input.grossAmount,
      });
      if (!check.matches) {
        throw new ApiError(
          PROBLEM_CODES.validationError,
          "Nominal bruto harus sesuai dengan jumlah unit × harga per unit.",
          [{
            path: ["body", "grossAmount"],
            code: "custom",
            message: `Gunakan sekitar ${moneyFromMinor(check.expectedGrossMinor)} untuk unit dan harga tersebut`,
          }],
        );
      }
    }

    return {
      type: input.type,
      instrumentId: await this.resolveInstrument(ledger, input),
      goalId: input.goalId ?? null,
      recommendationId: input.recommendationId ?? null,
      currency: input.currency,
      quantity: input.quantity ?? null,
      unitPrice: input.unitPrice ?? null,
      grossAmount: input.grossAmount,
      feeAmount: input.feeAmount,
      taxAmount: input.taxAmount,
      cashAmount: deriveCashAmount(input),
      occurredAt: new Date(input.occurredAt),
      idempotencyKey,
      notes: input.notes ?? null,
    };
  }

  /** Only units can run short, so only the entries of the instruments that this touches are read. */
  private async assertUnitsLast(ledger: LedgerPort, message: string, { replaced, write }: { replaced?: PortfolioTransactionRow; write?: TransactionWriteRecord }) {
    const touched = [replaced, write].flatMap((entry) => entry === undefined ? [] : asCostBasisTransaction(entry, "touched")?.instrumentId ?? []);
    if (touched.length === 0) return;
    const instrumentIds = [...new Set(touched)];
    assertSalesCovered(
      (await ledger.listActiveLedgerOf(instrumentIds)).filter(({ id }) => id !== replaced?.id),
      toUnitActions(await ledger.listCorporateActions(instrumentIds)),
      message,
      write && { id: replaced?.id ?? "pending-transaction", write },
    );
  }

  /** A device that was offline has chosen the ID already. */
  async createTransaction(input: CreatePortfolioTransaction, context: MutationContext, newId?: string) {
    return this.repository.withLedgerTransaction(context, async (ledger) => {
      const write = await this.toWrite(ledger, input, context.idempotencyKey);
      const existing = await ledger.findByIdempotencyKey(context.idempotencyKey);
      if (existing !== null) {
        if (!sameWrite(existing, write)) {
          throw new ApiError(
            PROBLEM_CODES.idempotencyConflict,
            "Idempotency key sudah digunakan untuk payload transaksi yang berbeda.",
          );
        }
        return { transaction: mapTransaction(existing), replayed: true };
      }

      await this.assertLinkable(ledger, write.goalId);
      await this.assertAccepted(ledger, write.recommendationId);
      await this.assertUnitsLast(ledger, OVERSOLD, { write });
      const id = await ledger.createTransaction(write, newId);
      const stored = id === null
        ? await ledger.findByIdempotencyKey(context.idempotencyKey)
        : await ledger.getTransaction(id);

      if (stored === null || !sameWrite(stored, write)) {
        throw new ApiError(PROBLEM_CODES.idempotencyConflict);
      }
      return { transaction: mapTransaction(stored), replayed: id === null };
    });
  }

  /** Whether an entry already is what this change would make of it. */
  async isAlready(id: string, input: ReplacePortfolioTransaction): Promise<boolean> {
    const existing = await this.repository.getTransaction(id);
    return existing !== null && sameWrite(existing, await this.toWrite(this.repository, input, existing.idempotencyKey));
  }

  async replaceTransaction(id: string, input: ReplacePortfolioTransaction, context: MutationContext) {
    return this.repository.withLedgerTransaction(context, async (ledger) => {
      const existing = await ledger.getTransaction(id);
      if (existing === null || existing.voidedAt !== null) {
        throw new ApiError(PROBLEM_CODES.resourceNotFound, "Transaksi tidak ditemukan atau sudah dibatalkan.");
      }
      assertIfMatch(context.ifMatch, existing);
      const write = await this.toWrite(ledger, input, existing.idempotencyKey);
      // A correction may keep the link to a goal that was archived since, or to
      // a recommendation about which the user changed their mind.
      if (write.goalId !== existing.goalId) await this.assertLinkable(ledger, write.goalId);
      if (write.recommendationId !== existing.recommendationId) await this.assertAccepted(ledger, write.recommendationId);
      await this.assertUnitsLast(ledger, OVERSOLD, { replaced: existing, write });
      if (!(await ledger.replaceTransaction(id, write))) {
        throw new ApiError(PROBLEM_CODES.portfolioConflict, "Transaksi berubah saat sedang disunting. Muat ulang lalu coba lagi.");
      }
      const stored = await ledger.getTransaction(id);
      if (stored === null) throw new ApiError(PROBLEM_CODES.resourceNotFound);
      return mapTransaction(stored);
    });
  }

  async voidTransaction(id: string, context: MutationContext) {
    return this.repository.withLedgerTransaction(context, async (ledger) => {
      const existing = await ledger.getTransaction(id);
      if (existing === null) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Transaksi tidak ditemukan.");
      if (existing.voidedAt !== null) return;
      assertIfMatch(context.ifMatch, existing);
      await this.assertUnitsLast(ledger, "Transaksi ini masih menjadi dasar untuk penjualan atau pencairan setelahnya. Koreksi transaksi terkait terlebih dahulu.", { replaced: existing });
      if (!(await ledger.voidTransaction(id))) {
        throw new ApiError(PROBLEM_CODES.portfolioConflict, "Transaksi berubah saat sedang dibatalkan. Muat ulang lalu coba lagi.");
      }
    });
  }

  async getSummary({ asOf }: PortfolioSummaryQuery = {}): Promise<PortfolioSummary> {
    const until = asOf === undefined ? undefined : new Date(asOf);
    if (until !== undefined && until.getTime() > Date.now()) {
      const message = "Waktu ringkasan tidak boleh di masa depan.";
      throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["query", "asOf"], code: "custom", message }]);
    }
    const { rows, costBases, positions: holdingDrafts, cashMinor: cashBalance } = await valueLedger(this.repository, { until, priceMaxAge: this.priceMaxAge });
    // Goals only keep their current target, which says nothing about the past.
    const goals = until === undefined ? await this.repository.listActiveGoalTargets() : [];

    const holdingsValue = holdingDrafts.reduce((sum, item) => sum + item.currentValue, 0n);
    const allocationBase = holdingsValue + (cashBalance > 0n ? cashBalance : 0n);
    const investedAmount = holdingDrafts.reduce((sum, item) => sum + item.holding.costBasisMinor, 0n);
    const unrealizedPnl = holdingsValue - investedAmount;
    const realizedPnl = costBases.reduce((sum, item) => sum + item.realizedPnlMinor, 0n);

    const holdings: PortfolioHolding[] = holdingDrafts.map(({ holding, instrument, price, priceQuality, maturedOn, latestPrice, currentValue }) => ({
      instrument: mapInstrument(instrument),
      quantity: quantityFromMicros(holding.quantityMicros),
      costBasis: moneyFromMinor(holding.costBasisMinor),
      averageUnitCost: holding.averageUnitCostMicroMinor === null ? null : formatUnitPrice(holding.averageUnitCostMicroMinor),
      latestUnitPrice: formatUnitPrice(latestPrice),
      currentValue: moneyFromMinor(currentValue),
      unrealizedPnl: moneyFromMinor(currentValue - holding.costBasisMinor),
      realizedPnl: moneyFromMinor(holding.realizedPnlMinor),
      allocationPercent: formatShare(currentValue * 100n, allocationBase, PERCENT_FRACTION_DIGITS),
      priceAsOf: price?.asOf.toISOString() ?? null,
      priceSource: price?.source ?? null,
      priceQuality,
      maturedOn,
    }));

    const allocationValues = new Map<AssetClass, bigint>();
    for (const item of holdingDrafts) {
      const assetClass = item.instrument.assetClass as AssetClass;
      allocationValues.set(assetClass, (allocationValues.get(assetClass) ?? 0n) + item.currentValue);
    }
    if (cashBalance !== 0n) allocationValues.set("cash", cashBalance);

    const latestTimestamp = Math.max(
      rows.at(-1)?.occurredAt.getTime() ?? 0,
      ...holdingDrafts.flatMap(({ price }) => price === null || price.source === null ? [] : [price.asOf.getTime()]),
    );

    return {
      currency: "IDR",
      asOf: (until ?? new Date(latestTimestamp === 0 ? Date.now() : latestTimestamp)).toISOString(),
      totalValue: moneyFromMinor(holdingsValue + cashBalance),
      investedAmount: moneyFromMinor(investedAmount),
      cashBalance: moneyFromMinor(cashBalance),
      unrealizedPnl: moneyFromMinor(unrealizedPnl),
      realizedPnl: moneyFromMinor(realizedPnl),
      transactionCount: rows.length,
      holdings,
      allocation: [...allocationValues.entries()].map(([assetClass, value]) => ({
        assetClass,
        value: moneyFromMinor(value),
        percent: formatShare(value * 100n, allocationBase, PERCENT_FRACTION_DIGITS),
      })),
      incomeAndCosts: summarizeIncomeAndCosts(rows),
      cashIncomplete: summarizeCashGap(rows),
      allocationDrift: summarizeDrift(allocationValues, goals),
    };
  }
}

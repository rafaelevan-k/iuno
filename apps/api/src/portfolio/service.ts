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
  calculateAllocationDrift,
  calculateHoldingsCostBasis,
  calculateIncomeAndCosts,
  calculateUnitsValue,
  checkGrossAmount,
  findCashShortfall,
  MONEY_FRACTION_DIGITS,
  QUANTITY_FRACTION_DIGITS,
  UNIT_PRICE_FRACTION_DIGITS,
  type PortfolioTransaction as CostBasisTransaction,
} from "@iuno/domain/portfolio";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { endOfJakartaDate, jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";

const PERCENT_FRACTION_DIGITS = 2;

const moneyToMinor = (value: string) =>
  parseDecimal(value, MONEY_FRACTION_DIGITS);
const moneyFromMinor = (value: bigint) =>
  formatDecimal(value, MONEY_FRACTION_DIGITS);
const quantityToMicros = (value: string) =>
  parseDecimal(value, QUANTITY_FRACTION_DIGITS);
const quantityFromMicros = (value: bigint) =>
  formatDecimal(value, QUANTITY_FRACTION_DIGITS);
const parseUnitPrice = (value: string) =>
  parseDecimal(value, UNIT_PRICE_FRACTION_DIGITS);
const formatUnitPrice = (value: bigint) =>
  formatDecimal(value, UNIT_PRICE_FRACTION_DIGITS);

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

function roundDivide(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) return quotient;
  return quotient + (remainder * 2n >= denominator ? 1n : 0n);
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

function mapInstrument(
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

function mapTransaction(row: PortfolioTransactionRow): PortfolioTransaction {
  return {
    id: row.id,
    type: row.type as PortfolioTransactionType,
    instrument: row.instrument === null ? null : mapInstrument(row.instrument),
    goalId: row.goalId,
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

function asCostBasisTransaction(
  row: PortfolioTransactionRow | TransactionWriteRecord,
  id: string,
): CostBasisTransaction | null {
  const type = row.type as PortfolioTransactionType;
  if (!["buy", "subscription", "sell", "redemption"].includes(type)) return null;
  if (row.instrumentId === null || row.quantity === null) {
    throw new ApiError(PROBLEM_CODES.portfolioConflict, "Data transaksi kepemilikan tidak lengkap.");
  }
  return {
    id,
    instrumentId: row.instrumentId,
    side: type === "buy" || type === "subscription" ? "buy" : "sell",
    quantityMicros: quantityToMicros(row.quantity),
    grossMinor: moneyToMinor(row.grossAmount),
    feeMinor: moneyToMinor(row.feeAmount),
    taxMinor: moneyToMinor(row.taxAmount),
    occurredAt: row.occurredAt.toISOString(),
  };
}

type HoldingPriceQuality = PortfolioHolding["priceQuality"];

const usableSnapshotQualities = new Set<string>([
  "valid",
  "warning",
  "stale",
] satisfies HoldingPriceQuality[]);

/** Price in millionths of a minor unit, or null when it cannot be trusted. */
function snapshotUnitPrice(values: Record<string, unknown>): bigint | null {
  for (const key of ["unitPrice", "price", "nav", "close"]) {
    const value = values[key];
    const decimal =
      typeof value === "number" && Number.isFinite(value)
        ? value.toFixed(UNIT_PRICE_FRACTION_DIGITS)
        : value;
    if (typeof decimal !== "string") continue;
    try {
      const price = parseUnitPrice(decimal);
      if (price >= 0n) return price;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return null;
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
  const largest = drift[0]?.driftBps;
  if (largest === undefined) return null;
  const formatPercent = (bps: bigint) => formatDecimal(bps, PERCENT_FRACTION_DIGITS);
  return {
    goalCount: goals.length,
    maxDriftPercent: formatPercent(largest < 0n ? -largest : largest),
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
  listInstruments(): Promise<PortfolioInstrument[]>;
  listTransactions(query: PortfolioTransactionQuery): Promise<CursorPage<PortfolioTransaction>>;
  getTransaction(id: string): Promise<PortfolioTransactionDetail>;
  getSummary(query?: PortfolioSummaryQuery): Promise<PortfolioSummary>;
  createTransaction(input: CreatePortfolioTransaction, context: MutationContext): Promise<{ transaction: PortfolioTransaction; replayed: boolean }>;
  replaceTransaction(id: string, input: ReplacePortfolioTransaction, context: MutationContext): Promise<PortfolioTransaction>;
  voidTransaction(id: string, context: MutationContext): Promise<void>;
}

type LedgerPort = Pick<
  PortfolioRepository,
  | "listInstruments"
  | "isLinkableGoal"
  | "ensureManualInstrument"
  | "listTransactions"
  | "listActiveLedger"
  | "listActiveGoalTargets"
  | "getTransaction"
  | "listTransactionAudit"
  | "findByIdempotencyKey"
  | "createTransaction"
  | "replaceTransaction"
  | "voidTransaction"
  | "getLatestMarketSnapshots"
>;

export type PortfolioRepositoryPort = LedgerPort & {
  withLedgerTransaction<Result>(
    context: { traceId: string },
    work: (ledger: LedgerPort) => Promise<Result>,
  ): Promise<Result>;
};

export class PortfolioService implements PortfolioOperations {
  constructor(private readonly repository: PortfolioRepositoryPort) {}

  async listInstruments() {
    return (await this.repository.listInstruments()).map(mapInstrument);
  }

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
    if (input.instrumentId !== undefined) return input.instrumentId;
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

  private async assertLedgerValid(ledger: LedgerPort, candidate: TransactionWriteRecord, replacingId?: string) {
    const rows = await ledger.listActiveLedger();
    const costBasisTransactions = rows
      .filter((row) => row.id !== replacingId)
      .map((row) => asCostBasisTransaction({ ...row, instrumentId: row.instrument?.id ?? null }, row.id))
      .filter((row): row is CostBasisTransaction => row !== null);
    const proposed = asCostBasisTransaction(candidate, replacingId ?? "pending-transaction");
    if (proposed !== null) costBasisTransactions.push(proposed);

    try {
      calculateHoldingsCostBasis(costBasisTransactions);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new ApiError(
          PROBLEM_CODES.portfolioConflict,
          "Jumlah penjualan atau pencairan melebihi unit yang tercatat.",
        );
      }
      throw error;
    }
  }

  private assertRowsLedgerValid(rows: PortfolioTransactionRow[], excludingId: string) {
    const costBasisTransactions = rows
      .filter((row) => row.id !== excludingId && row.voidedAt === null)
      .map((row) => asCostBasisTransaction(row, row.id))
      .filter((row): row is CostBasisTransaction => row !== null);
    try {
      calculateHoldingsCostBasis(costBasisTransactions);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new ApiError(
          PROBLEM_CODES.portfolioConflict,
          "Transaksi ini masih menjadi dasar untuk penjualan atau pencairan setelahnya. Koreksi transaksi terkait terlebih dahulu.",
        );
      }
      throw error;
    }
  }

  async createTransaction(input: CreatePortfolioTransaction, context: MutationContext) {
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
      await this.assertLedgerValid(ledger, write);
      const id = await ledger.createTransaction(write);
      const stored = id === null
        ? await ledger.findByIdempotencyKey(context.idempotencyKey)
        : await ledger.getTransaction(id);

      if (stored === null || !sameWrite(stored, write)) {
        throw new ApiError(PROBLEM_CODES.idempotencyConflict);
      }
      return { transaction: mapTransaction(stored), replayed: id === null };
    });
  }

  async replaceTransaction(id: string, input: ReplacePortfolioTransaction, context: MutationContext) {
    return this.repository.withLedgerTransaction(context, async (ledger) => {
      const existing = await ledger.getTransaction(id);
      if (existing === null || existing.voidedAt !== null) {
        throw new ApiError(PROBLEM_CODES.resourceNotFound, "Transaksi tidak ditemukan atau sudah dibatalkan.");
      }
      assertIfMatch(context.ifMatch, existing);
      const write = await this.toWrite(ledger, input, existing.idempotencyKey);
      // A correction may keep the link to a goal that was archived since.
      if (write.goalId !== existing.goalId) await this.assertLinkable(ledger, write.goalId);
      await this.assertLedgerValid(ledger, write, id);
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
      const rows = await ledger.listActiveLedger();
      this.assertRowsLedgerValid(rows, id);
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
    const rows = await this.repository.listActiveLedger(until);
    const investmentRows = rows
      .map((row) => asCostBasisTransaction({ ...row, instrumentId: row.instrument?.id ?? null }, row.id))
      .filter((row): row is CostBasisTransaction => row !== null);
    const costBases = calculateHoldingsCostBasis(investmentRows);
    const snapshots = await this.repository.getLatestMarketSnapshots(costBases.map((holding) => holding.instrumentId), until);
    // Goals only keep their current target, which says nothing about the past.
    const goals = until === undefined ? await this.repository.listActiveGoalTargets() : [];
    const snapshotByInstrument = new Map(snapshots.map((snapshot) => [snapshot.instrumentId, snapshot]));
    const instrumentById = new Map(
      rows.flatMap((row) => row.instrument === null ? [] : [[row.instrument.id, row.instrument] as const]),
    );

    const holdingDrafts = costBases
      .filter((holding) => holding.quantityMicros > 0n)
      .map((holding) => {
        const instrument = instrumentById.get(holding.instrumentId);
        if (instrument === undefined) throw new ApiError(PROBLEM_CODES.portfolioConflict, "Referensi instrumen portofolio tidak tersedia.");
        const snapshot = snapshotByInstrument.get(holding.instrumentId);
        const snapshotPrice = snapshot !== undefined && usableSnapshotQualities.has(snapshot.qualityStatus)
          ? snapshotUnitPrice(snapshot.normalizedValues)
          : null;
        // Without a usable market price the last recorded price is only a
        // placeholder, so it is reported as "unavailable".
        const lastPriced = rows.findLast((row) => row.instrument?.id === holding.instrumentId && row.unitPrice !== null);
        const latestPrice = snapshotPrice ?? parseUnitPrice(lastPriced?.unitPrice ?? "0");
        return {
          holding,
          instrument,
          priceSnapshot: snapshotPrice === null ? undefined : snapshot,
          latestPrice,
          priceAsOf: (snapshotPrice === null ? lastPriced?.occurredAt : snapshot?.asOf)?.toISOString() ?? null,
          currentValue: calculateUnitsValue(holding.quantityMicros, latestPrice),
        };
      });

    const holdingsValue = holdingDrafts.reduce((sum, item) => sum + item.currentValue, 0n);
    const cashBalance = rows.reduce((sum, row) => sum + moneyToMinor(row.cashAmount), 0n);
    const allocationBase = holdingsValue + (cashBalance > 0n ? cashBalance : 0n);
    const investedAmount = holdingDrafts.reduce((sum, item) => sum + item.holding.costBasisMinor, 0n);
    const unrealizedPnl = holdingsValue - investedAmount;
    const realizedPnl = costBases.reduce((sum, item) => sum + item.realizedPnlMinor, 0n);

    const holdings: PortfolioHolding[] = holdingDrafts.map(({ holding, instrument, priceSnapshot, latestPrice, priceAsOf, currentValue }) => ({
      instrument: mapInstrument(instrument),
      quantity: quantityFromMicros(holding.quantityMicros),
      costBasis: moneyFromMinor(holding.costBasisMinor),
      averageUnitCost: holding.averageUnitCostMicroMinor === null ? null : formatUnitPrice(holding.averageUnitCostMicroMinor),
      latestUnitPrice: formatUnitPrice(latestPrice),
      currentValue: moneyFromMinor(currentValue),
      unrealizedPnl: moneyFromMinor(currentValue - holding.costBasisMinor),
      realizedPnl: moneyFromMinor(holding.realizedPnlMinor),
      allocationPercent: allocationBase <= 0n ? "0" : formatDecimal(roundDivide(currentValue * 10_000n, allocationBase), 2),
      priceAsOf,
      priceSource: priceSnapshot?.source ?? null,
      priceQuality: priceSnapshot === undefined ? "unavailable" : priceSnapshot.qualityStatus as HoldingPriceQuality,
    }));

    const allocationValues = new Map<AssetClass, bigint>();
    for (const item of holdingDrafts) {
      const assetClass = item.instrument.assetClass as AssetClass;
      allocationValues.set(assetClass, (allocationValues.get(assetClass) ?? 0n) + item.currentValue);
    }
    if (cashBalance !== 0n) allocationValues.set("cash", cashBalance);

    const latestTimestamp = Math.max(
      rows.at(-1)?.occurredAt.getTime() ?? 0,
      ...holdingDrafts.flatMap(({ priceSnapshot }) => priceSnapshot === undefined ? [] : [priceSnapshot.asOf.getTime()]),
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
        percent: allocationBase <= 0n ? "0" : formatDecimal(roundDivide(value * 10_000n, allocationBase), 2),
      })),
      incomeAndCosts: summarizeIncomeAndCosts(rows),
      cashIncomplete: summarizeCashGap(rows),
      allocationDrift: summarizeDrift(allocationValues, goals),
    };
  }
}

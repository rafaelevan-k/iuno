import {
  assertNonEmpty,
  assertNonNegative,
  assertPositive,
  parseInstant,
  roundDivide,
} from "../internal/assertions.js";
import { applyUnitAction, validateUnitAction, type UnitAction } from "./unit-actions.js";

export const QUANTITY_SCALE = 1_000_000n;
const MICROS_PER_MINOR = 1_000_000n;

export type PortfolioTransaction = Readonly<{
  id: string;
  instrumentId: string;
  side: "buy" | "sell";
  quantityMicros: bigint;
  /** Recorded amount before fee and tax; never recomputed from a unit price. */
  grossMinor: bigint;
  feeMinor?: bigint;
  taxMinor?: bigint;
  occurredAt: string;
}>;

export type OpenLot = Readonly<{
  sourceTransactionId: string;
  acquiredAt: string;
  quantityMicros: bigint;
  costBasisMinor: bigint;
}>;

export type HoldingCostBasis = Readonly<{
  instrumentId: string;
  quantityMicros: bigint;
  costBasisMinor: bigint;
  /** In millionths of a minor unit, because fund NAVs exceed 2 decimals. */
  averageUnitCostMicroMinor: bigint | null;
  realizedPnlMinor: bigint;
  openLots: readonly OpenLot[];
}>;

/** What a sale brought in, next to what its units had cost. */
export type RealizedSale = Readonly<{
  transactionId: string;
  instrumentId: string;
  soldAt: string;
  /** When the oldest of the units was bought. */
  heldSince: string;
  costMinor: bigint;
  /** After the fee and the tax. */
  netProceedsMinor: bigint;
}>;

type MutableLot = {
  sourceTransactionId: string;
  acquiredAt: string;
  quantityMicros: bigint;
  costBasisMinor: bigint;
};

type InstrumentState = {
  lots: MutableLot[];
  realizedPnlMinor: bigint;
};

function validateTransaction(transaction: PortfolioTransaction): void {
  assertNonEmpty(transaction.id, "transaction.id");
  assertNonEmpty(transaction.instrumentId, "transaction.instrumentId");
  assertPositive(transaction.quantityMicros, "transaction.quantityMicros");
  assertNonNegative(transaction.grossMinor, "transaction.grossMinor");
  assertNonNegative(transaction.feeMinor ?? 0n, "transaction.feeMinor");
  assertNonNegative(transaction.taxMinor ?? 0n, "transaction.taxMinor");
  parseInstant(transaction.occurredAt, "transaction.occurredAt");
}

function consumeLots(
  state: InstrumentState,
  transaction: PortfolioTransaction,
): bigint {
  let remainingQuantity = transaction.quantityMicros;
  let consumedCost = 0n;

  for (const lot of state.lots) {
    if (remainingQuantity === 0n) {
      break;
    }

    const consumedQuantity =
      remainingQuantity < lot.quantityMicros
        ? remainingQuantity
        : lot.quantityMicros;
    const allocatedCost =
      consumedQuantity === lot.quantityMicros
        ? lot.costBasisMinor
        : roundDivide(
            lot.costBasisMinor * consumedQuantity,
            lot.quantityMicros,
          );

    lot.quantityMicros -= consumedQuantity;
    lot.costBasisMinor -= allocatedCost;
    remainingQuantity -= consumedQuantity;
    consumedCost += allocatedCost;
  }

  if (remainingQuantity > 0n) {
    throw new RangeError(
      `sell transaction ${transaction.id} exceeds the open quantity for ${transaction.instrumentId}`,
    );
  }

  state.lots = state.lots.filter((lot) => lot.quantityMicros > 0n);
  return consumedCost;
}

/**
 * Gives every lot its new units. The holding as a whole is rounded, not each
 * lot, and the newest lots take the difference.
 */
function applyToLots(state: InstrumentState, action: UnitAction): void {
  const before = state.lots.reduce((total, lot) => total + lot.quantityMicros, 0n);
  const after = applyUnitAction(before, action);
  let [seenBefore, seenAfter, homelessCost] = [0n, 0n, 0n];
  for (const lot of state.lots) {
    seenBefore += lot.quantityMicros;
    const exact = (seenBefore * action.unitsAfter) / action.unitsBefore;
    const reached = seenBefore === before || exact > after ? after : exact;
    lot.quantityMicros = reached - seenAfter;
    seenAfter = reached;
    lot.costBasisMinor += homelessCost;
    // A lot can be too small for any new unit; its cost moves to the next one.
    homelessCost = lot.quantityMicros === 0n ? lot.costBasisMinor : 0n;
  }
  state.lots = state.lots.filter((lot) => lot.quantityMicros > 0n);
  const last = state.lots.at(-1);
  if (last !== undefined) last.costBasisMinor += homelessCost;
}

/** What one unit cost, with the digits of a unit price. */
export function averageUnitCost(costBasisMinor: bigint, quantityMicros: bigint): bigint {
  return roundDivide(costBasisMinor * MICROS_PER_MINOR * QUANTITY_SCALE, quantityMicros);
}

/** Goes through the transactions in order and can be asked for the holdings on the way. */
class Replay {
  /** Every sale so far. */
  readonly sales: RealizedSale[] = [];
  private readonly states = new Map<string, InstrumentState>();
  private readonly pendingTransactions: { transaction: PortfolioTransaction; timestamp: number }[];
  private readonly pendingActions: { action: UnitAction; timestamp: number }[];
  /** Undefined after a change. */
  private described: readonly HoldingCostBasis[] | undefined;

  constructor(transactions: readonly PortfolioTransaction[], actions: readonly UnitAction[]) {
    const seenTransactionIds = new Set<string>();
    this.pendingTransactions = transactions
      .map((transaction, index) => {
        validateTransaction(transaction);
        if (seenTransactionIds.has(transaction.id)) {
          throw new RangeError(`duplicate transaction id: ${transaction.id}`);
        }
        seenTransactionIds.add(transaction.id);
        return {
          transaction,
          index,
          timestamp: parseInstant(transaction.occurredAt, "transaction.occurredAt"),
        };
      })
      // Times are often only known to the minute or the day, so at the same moment
      // units count as bought before they are sold. The last comes first, to be popped.
      .sort((left, right) => right.timestamp - left.timestamp
        || Number(right.transaction.side === "sell") - Number(left.transaction.side === "sell")
        || right.index - left.index);
    this.pendingActions = actions
      .map((action, index) => {
        validateUnitAction(action);
        return { action, index, timestamp: parseInstant(action.effectiveAt, "action.effectiveAt") };
      })
      .sort((left, right) => right.timestamp - left.timestamp || right.index - left.index);
  }

  /** Includes what happens at that very moment. */
  advanceTo(moment: number): void {
    for (let next = this.pendingTransactions.at(-1); next !== undefined && next.timestamp <= moment; next = this.pendingTransactions.at(-1)) {
      // An action comes before everything else at its moment.
      this.applyActionsUntil(next.timestamp);
      this.pendingTransactions.pop();
      this.applyTransaction(next.transaction);
    }
    this.applyActionsUntil(moment);
  }

  describe(): readonly HoldingCostBasis[] {
    this.described ??= [...this.states.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([instrumentId, state]) => {
        const quantityMicros = state.lots.reduce((total, lot) => total + lot.quantityMicros, 0n);
        const costBasisMinor = state.lots.reduce((total, lot) => total + lot.costBasisMinor, 0n);
        return {
          instrumentId,
          quantityMicros,
          costBasisMinor,
          averageUnitCostMicroMinor: quantityMicros === 0n ? null : averageUnitCost(costBasisMinor, quantityMicros),
          realizedPnlMinor: state.realizedPnlMinor,
          openLots: state.lots.map((lot) => ({ ...lot })),
        };
      });
    return this.described;
  }

  private applyActionsUntil(moment: number): void {
    for (let next = this.pendingActions.at(-1); next !== undefined && next.timestamp <= moment; next = this.pendingActions.at(-1)) {
      this.pendingActions.pop();
      const state = this.states.get(next.action.instrumentId);
      if (state === undefined || state.lots.length === 0) continue;
      applyToLots(state, next.action);
      this.described = undefined;
    }
  }

  private applyTransaction(transaction: PortfolioTransaction): void {
    this.described = undefined;
    const state = this.states.get(transaction.instrumentId) ?? { lots: [], realizedPnlMinor: 0n };
    this.states.set(transaction.instrumentId, state);

    const feeMinor = transaction.feeMinor ?? 0n;
    const taxMinor = transaction.taxMinor ?? 0n;
    const { grossMinor } = transaction;

    if (transaction.side === "buy") {
      state.lots.push({
        sourceTransactionId: transaction.id,
        acquiredAt: transaction.occurredAt,
        quantityMicros: transaction.quantityMicros,
        costBasisMinor: grossMinor + feeMinor + taxMinor,
      });
      return;
    }

    const heldSince = state.lots[0]?.acquiredAt ?? transaction.occurredAt;
    const consumedCost = consumeLots(state, transaction);
    const netProceeds = grossMinor - feeMinor - taxMinor;
    this.sales.push({ transactionId: transaction.id, instrumentId: transaction.instrumentId, soldAt: transaction.occurredAt, heldSince, costMinor: consumedCost, netProceedsMinor: netProceeds });
    state.realizedPnlMinor += netProceeds - consumedCost;
  }
}

/** `actions` change the number of units and never what they cost together. */
export function calculateHoldingsCostBasis(
  transactions: readonly PortfolioTransaction[],
  actions: readonly UnitAction[] = [],
): readonly HoldingCostBasis[] {
  const replay = new Replay(transactions, actions);
  replay.advanceTo(Infinity);
  return replay.describe();
}

/** Every sale, the oldest first. The first units bought are the first ones sold. */
export function listSales(transactions: readonly PortfolioTransaction[], actions: readonly UnitAction[] = []): readonly RealizedSale[] {
  const replay = new Replay(transactions, actions);
  replay.advanceTo(Infinity);
  return replay.sales;
}

/**
 * The holdings at each of these moments, which go from early to late. What
 * happens at a moment counts for it. Going through the transactions once makes
 * a value for every day of many years affordable.
 */
export function calculateHoldingsAt(
  transactions: readonly PortfolioTransaction[],
  actions: readonly UnitAction[],
  moments: readonly Date[],
): readonly (readonly HoldingCostBasis[])[] {
  const replay = new Replay(transactions, actions);
  let previous = -Infinity;
  return moments.map((moment) => {
    const timestamp = parseInstant(moment, "moment");
    if (timestamp < previous) throw new RangeError("moments must go from early to late");
    previous = timestamp;
    replay.advanceTo(timestamp);
    return replay.describe();
  });
}

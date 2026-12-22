import {
  assertNonEmpty,
  assertNonNegative,
  assertPositive,
  parseInstant,
  roundDivide,
} from "../internal/assertions.js";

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

export function calculateHoldingsCostBasis(
  transactions: readonly PortfolioTransaction[],
): readonly HoldingCostBasis[] {
  const seenTransactionIds = new Set<string>();
  const states = new Map<string, InstrumentState>();

  const orderedTransactions = transactions
    .map((transaction, index) => {
      validateTransaction(transaction);
      return {
        transaction,
        index,
        timestamp: parseInstant(transaction.occurredAt, "transaction.occurredAt"),
      };
    })
    // Times are often only known to the minute or the day, so at the same moment
    // units count as bought before they are sold.
    .sort((left, right) => left.timestamp - right.timestamp
      || Number(left.transaction.side === "sell") - Number(right.transaction.side === "sell")
      || left.index - right.index);

  for (const { transaction } of orderedTransactions) {
    if (seenTransactionIds.has(transaction.id)) {
      throw new RangeError(`duplicate transaction id: ${transaction.id}`);
    }
    seenTransactionIds.add(transaction.id);

    const state = states.get(transaction.instrumentId) ?? {
      lots: [],
      realizedPnlMinor: 0n,
    };
    states.set(transaction.instrumentId, state);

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
      continue;
    }

    const consumedCost = consumeLots(state, transaction);
    const netProceeds = grossMinor - feeMinor - taxMinor;
    state.realizedPnlMinor += netProceeds - consumedCost;
  }

  return [...states.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([instrumentId, state]) => {
      const quantityMicros = state.lots.reduce(
        (total, lot) => total + lot.quantityMicros,
        0n,
      );
      const costBasisMinor = state.lots.reduce(
        (total, lot) => total + lot.costBasisMinor,
        0n,
      );

      return {
        instrumentId,
        quantityMicros,
        costBasisMinor,
        averageUnitCostMicroMinor:
          quantityMicros === 0n
            ? null
            : roundDivide(
                costBasisMinor * MICROS_PER_MINOR * QUANTITY_SCALE,
                quantityMicros,
              ),
        realizedPnlMinor: state.realizedPnlMinor,
        openLots: state.lots.map((lot) => ({ ...lot })),
      };
    });
}

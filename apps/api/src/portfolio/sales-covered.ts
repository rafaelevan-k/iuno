import { PROBLEM_CODES, type PortfolioTransactionType } from "@iuno/contracts";
import type { PortfolioTransactionRow, TransactionWriteRecord } from "@iuno/db";
import { parseDecimal } from "@iuno/domain/decimal";
import {
  calculateHoldingsCostBasis,
  MONEY_FRACTION_DIGITS,
  QUANTITY_FRACTION_DIGITS,
  type PortfolioTransaction as CostBasisTransaction,
  type UnitAction,
} from "@iuno/domain/portfolio";

import { ApiError } from "../http/errors.js";

const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);

/** Null for an entry that changes no units. */
export function asCostBasisTransaction(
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
    quantityMicros: parseDecimal(row.quantity, QUANTITY_FRACTION_DIGITS),
    grossMinor: toMinor(row.grossAmount),
    feeMinor: toMinor(row.feeAmount),
    taxMinor: toMinor(row.taxAmount),
    occurredAt: row.occurredAt.toISOString(),
  };
}

/** Refuses with `message` when more units are sold than were held at that moment. */
export function assertSalesCovered(
  rows: readonly PortfolioTransactionRow[],
  actions: readonly UnitAction[],
  message: string,
  proposed?: { id: string; write: TransactionWriteRecord },
): void {
  const entries = rows.map((row) => asCostBasisTransaction(row, row.id));
  if (proposed !== undefined) entries.push(asCostBasisTransaction(proposed.write, proposed.id));
  try {
    calculateHoldingsCostBasis(entries.filter((entry) => entry !== null), actions);
  } catch (error) {
    if (error instanceof RangeError) throw new ApiError(PROBLEM_CODES.portfolioConflict, message);
    throw error;
  }
}

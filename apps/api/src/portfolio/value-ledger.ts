import type { CorporateActionRow, PortfolioRepository, PortfolioTransactionRow } from "@iuno/db";
import { calculateHoldingsCostBasis, type HoldingCostBasis, type UnitAction } from "@iuno/domain/portfolio";
import type { PriceMaxAge } from "@iuno/domain/prices";

import { toUnitActions } from "../instruments/corporate-actions.js";
import { startOfJakartaDate } from "../jakarta-time.js";
import { moneyToMinor } from "./amounts.js";
import { asCostBasisTransaction } from "./sales-covered.js";
import { valueHoldings, type ValuedPosition } from "./valuation.js";

export type LedgerReader = Pick<PortfolioRepository, "listActiveLedger" | "listCorporateActions" | "getLatestMarketSnapshots">;

export type ValuedLedger = {
  valuedAt: Date;
  /** Oldest first. */
  rows: PortfolioTransactionRow[];
  corporateActions: CorporateActionRow[];
  unitActions: UnitAction[];
  /** Also of what was sold completely. */
  costBases: readonly HoldingCostBasis[];
  /** Only what is still held. */
  positions: ValuedPosition[];
  /** Below zero when deposits are missing. */
  cashMinor: bigint;
};

/** Everything that the user owns and what it is worth, now or at a moment in the past. */
export async function valueLedger(ledger: LedgerReader, { until, priceMaxAge }: { until?: Date | undefined; priceMaxAge?: PriceMaxAge | undefined } = {}): Promise<ValuedLedger> {
  const rows = await ledger.listActiveLedger(until);
  const investmentRows = rows
    .map((row) => asCostBasisTransaction(row, row.id))
    .filter((row) => row !== null);
  const valuedAt = until ?? new Date();
  // An action that is announced but not in effect yet changes nothing so far.
  const corporateActions = (await ledger.listCorporateActions())
    .filter(({ effectiveDate }) => startOfJakartaDate(effectiveDate) <= valuedAt);
  const unitActions = toUnitActions(corporateActions);
  const costBases = calculateHoldingsCostBasis(investmentRows, unitActions);
  const snapshots = await ledger.getLatestMarketSnapshots(costBases.map((holding) => holding.instrumentId), until);
  const snapshotByInstrument = new Map(snapshots.map((snapshot) => [snapshot.instrumentId, snapshot]));

  return {
    valuedAt,
    rows,
    corporateActions,
    unitActions,
    costBases,
    positions: valueHoldings(costBases, {
      valuedAt,
      instruments: new Map(rows.flatMap((row) => row.instrument === null ? [] : [[row.instrument.id, row.instrument] as const])),
      corporateActions,
      unitActions,
      priceOf: (id) => snapshotByInstrument.get(id),
      lastTradeOf: (id) => rows.findLast((row) => row.instrument?.id === id && row.unitPrice !== null),
      priceMaxAge,
    }),
    cashMinor: rows.reduce((sum, row) => sum + moneyToMinor(row.cashAmount), 0n),
  };
}

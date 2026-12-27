import { createHash } from "node:crypto";

import { HoldingSnapshotRepository, type HoldingSnapshotRecord, type IunoDatabase } from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";

import { jakartaDateOf } from "../jakarta-time.js";
import { formatShare, formatUnitPrice, moneyFromMinor, quantityFromMicros } from "./amounts.js";
import { closeOf, datesBetween, listCashDays, valueDays, type DayValue } from "./daily-values.js";

/** Change it when the same ledger and prices give another value; every day then gets a new version. */
export const VALUATION_FORMULA_VERSION = "valuation-v1";
const ALLOCATION_FRACTION_DIGITS = 10;
const DAY_MS = 86_400_000;

type SnapshotContent = Omit<HoldingSnapshotRecord, "version" | "fingerprint">;

/**
 * Stores what the portfolio was worth at the end of every finished day since
 * the first transaction. A day whose value is still the same is left alone, so
 * running it again adds nothing; a day that changed, such as after a corrected
 * transaction, a split, or a late price, gets a new version.
 */
export async function recordDailyValues(
  db: IunoDatabase,
  userId: string,
  { traceId, now = new Date(), priceMaxAge }: { traceId: string; now?: Date; priceMaxAge?: PriceMaxAge | undefined },
): Promise<{ added: number }> {
  return new HoldingSnapshotRepository(db, userId).withSnapshotTransaction({ traceId }, async ({ snapshots, ledger, prices }) => {
    const yesterday = jakartaDateOf(new Date(now.getTime() - DAY_MS));
    const rows = await ledger.listActiveLedger(closeOf(yesterday));
    const stored = new Map((await snapshots.listLatest()).map((snapshot) => [jakartaDateOf(snapshot.asOf), snapshot]));
    // Days before the first transaction only matter when an earlier one was there before.
    const [from] = [rows[0] && jakartaDateOf(rows[0].occurredAt), stored.keys().next().value].filter((date) => date !== undefined).sort();
    if (from === undefined) return { added: 0 };

    const instrumentIds = [...new Set(rows.flatMap(({ instrument }) => instrument === null ? [] : [instrument.id]))];
    const cashByDate = new Map(listCashDays(rows, yesterday).map((day) => [day.date, day]));
    const values = valueDays({
      rows,
      corporateActions: await ledger.listCorporateActions(),
      prices: await prices.listUnitPrices(instrumentIds),
      dates: datesBetween(from, yesterday),
      now,
      priceMaxAge,
    });
    const records = values.flatMap((value) => {
      const cash = cashByDate.get(value.date) ?? { balanceMinor: 0n, depositsMinor: 0n, withdrawalsMinor: 0n };
      const content = describe(value, cash);
      const fingerprint = createHash("sha256").update(JSON.stringify(content)).digest("hex");
      const latest = stored.get(value.date);
      return latest?.fingerprint === fingerprint ? [] : [{ ...content, fingerprint, version: (latest?.version ?? 0) + 1 }];
    });
    await snapshots.add(records);
    return { added: records.length };
  });
}

function describe(
  { valuedAt, positions, holdingsMinor, investedMinor, realizedMinor, priceCoverage, incomeAndCostsOf }: DayValue,
  cash: { balanceMinor: bigint; depositsMinor: bigint; withdrawalsMinor: bigint },
): SnapshotContent {
  const allocationBase = holdingsMinor + (cash.balanceMinor > 0n ? cash.balanceMinor : 0n);
  return {
    asOf: valuedAt,
    transactionCutoffAt: valuedAt,
    currency: "IDR",
    totalCost: moneyFromMinor(investedMinor),
    totalValue: moneyFromMinor(holdingsMinor + cash.balanceMinor),
    cashBalance: moneyFromMinor(cash.balanceMinor),
    realizedPnl: moneyFromMinor(realizedMinor),
    unrealizedPnl: moneyFromMinor(holdingsMinor - investedMinor),
    deposits: moneyFromMinor(cash.depositsMinor),
    withdrawals: moneyFromMinor(cash.withdrawalsMinor),
    priceCoverage,
    formulaVersion: VALUATION_FORMULA_VERSION,
    positions: positions.map(({ holding, price, priceQuality, latestPrice, currentValue }) => {
      const { dividendsMinor, couponsMinor, feesMinor, taxesMinor } = incomeAndCostsOf(holding.instrumentId);
      return {
        instrumentId: holding.instrumentId,
        marketSnapshotId: price?.marketSnapshotId ?? null,
        quantity: quantityFromMicros(holding.quantityMicros),
        averageCost: formatUnitPrice(holding.averageUnitCostMicroMinor ?? 0n),
        unitPrice: formatUnitPrice(latestPrice),
        priceAsOf: price?.asOf ?? null,
        priceQuality,
        costBasis: moneyFromMinor(holding.costBasisMinor),
        marketValue: moneyFromMinor(currentValue),
        realizedPnl: moneyFromMinor(holding.realizedPnlMinor),
        unrealizedPnl: moneyFromMinor(currentValue - holding.costBasisMinor),
        incomeAmount: moneyFromMinor(dividendsMinor + couponsMinor),
        feeAmount: moneyFromMinor(feesMinor),
        taxAmount: moneyFromMinor(taxesMinor),
        allocation: formatShare(currentValue, allocationBase, ALLOCATION_FRACTION_DIGITS),
      };
    }),
  };
}

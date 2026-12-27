import { randomUUID } from "node:crypto";

import { withUserTransaction, type IunoDatabase } from "@iuno/db";
import { corporateActions, instruments, transactions } from "@iuno/db/schema";
import { sql } from "drizzle-orm";

import { jakartaDateOf, startOfJakartaDate } from "../../jakarta-time.js";

const DAY_MS = 86_400_000;
const YEARS = 5;
const DAYS = 365 * YEARS + 1;
const CLASSES = ["equity", "money_market_fund", "equity", "bond_fund", "equity", "equity_fund", "government_bond", "corporate_bond"] as const;

export type LedgerSize = {
  instruments: number;
  /** Those that the owner bought at some time. */
  traded: number;
  transactions: number;
};
export const FIVE_YEARS: LedgerSize = { instruments: 200, traded: 40, transactions: 5_000 };

/** The same numbers every time, spread evenly between 0 and 1. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

type Traded = { id: string; assetClass: (typeof CLASSES)[number]; base: number; number: number; splitOn: number | null };

const FREE = { percent: "0", fixed: "0", minimum: "0" };
/** The first price of a unit. Half of it after a split. */
const baseOf = (number: number, assetClass: string) => assetClass === "equity" ? 400 + number * 40 : assetClass.endsWith("_bond") ? 1_000_000 : 1_000 + number * 5;
const waveOf = (number: number) => 25 + number % 23;
const priceOn = ({ base, number, splitOn }: Traded, day: number) => base * (1 + 0.00025 * day + 0.08 * Math.sin(day / waveOf(number) + number)) / (splitOn !== null && day >= splitOn ? 2 : 1);

/**
 * What a busy owner has after using Iuno for five years: a price of every
 * instrument on every working day, and a ledger in which nothing was sold that
 * they did not have. Call it as the owner of the database. `first` is the number
 * of the first instrument, for a second time.
 */
export async function seedLedger(db: IunoDatabase, userId: string, { instruments: instrumentCount, traded: tradedCount, transactions: transactionCount }: LedgerSize, first = 0) {
  const today = startOfJakartaDate(jakartaDateOf(new Date())).getTime();
  const firstDay = today - DAYS * DAY_MS;
  const dateOf = (day: number) => jakartaDateOf(new Date(firstDay + day * DAY_MS));

  const catalog = Array.from({ length: instrumentCount }, (_, index): Traded & { row: typeof instruments.$inferInsert } => {
    const [number, assetClass] = [first + index, CLASSES[index % CLASSES.length]!];
    const [id, isShare, isBond] = [randomUUID(), assetClass === "equity", assetClass.endsWith("_bond")];
    return {
      id, assetClass, number, base: baseOf(number, assetClass),
      splitOn: isShare && index < 20 ? 700 + index * 10 : null,
      row: {
        id, assetClass, externalId: `performance:${number}`, name: `${isShare ? "PT" : isBond ? "Obligasi" : "Reksa Dana"} Contoh ${String(number).padStart(3, "0")}`,
        symbol: isShare ? `C${String(number).padStart(3, "0")}` : null, issuerOrManager: `Penerbit ${number % 35}`,
        minimumOrder: isBond ? "1000000" : isShare ? "0" : "10000", lotSize: isShare ? "100" : isBond ? "1" : "0.0001",
        feeSchedule: { buy: isShare ? { percent: "0.15", fixed: "0", minimum: "0" } : FREE, sell: isShare ? { percent: "0.25", fixed: "0", minimum: "0" } : FREE, annualPercent: isShare || isBond ? null : "1.5" },
        riskLevel: { money_market_fund: 1, government_bond: 2, bond_fund: 3, corporate_bond: 4, equity_fund: 5, equity: 6 }[assetClass], horizonMonthsMinimum: isShare ? 60 : 0,
        liquidityTerms: { access: "daily", settlementDays: 2, lockUpMonths: 0, notes: null }, category: "Umum", benchmark: "Indeks pasar",
        ...(isBond ? { couponRate: "6.25", couponsPerYear: 2 as const, faceValue: "1000000", maturityDate: "2036-06-15", rating: "idAAA" } : {}),
        metadataStatus: "complete", metadataSource: "Prospektus", metadataVerifiedOn: "2026-01-01", createdAt: new Date(firstDay),
      },
    };
  });

  await withUserTransaction(db, { userId, actorType: "system", traceId: randomUUID() }, async (transaction) => {
    await transaction.insert(instruments).values(catalog.map(({ row }) => row));
    const splits = catalog.flatMap(({ id, splitOn }) => splitOn === null ? [] : [{ instrumentId: id, type: "stock_split", effectiveDate: dateOf(splitOn), unitsBefore: "1", unitsAfter: "2", fractionRule: "keep", source: "Pengumuman bursa" }]);
    if (splits.length > 0) await transaction.insert(corporateActions).values(splits);
    for (const { id, number, base, splitOn } of catalog) {
      await transaction.execute(sql`
        insert into market_snapshots (instrument_id, source, as_of, received_at, quality_status, quality_issues, unit_price, raw_payload, normalized_values, normalization_version)
        select ${id}::uuid, 'Laman bursa', at, at + interval '1 hour', 'valid', '{}', price,
          jsonb_build_object('date', to_char(at, 'YYYY-MM-DD'), 'open', price, 'high', price, 'low', price, 'close', price, 'volume', 1000000), jsonb_build_object('unitPrice', price::text), 'performance-v1'
        from (
          select day, ${new Date(firstDay).toISOString()}::timestamptz + day * interval '1 day' as at,
            round((${base}::float8 * (1 + 0.00025 * day + 0.08 * sin(day / ${waveOf(number)}::float8 + ${number}::float8)) / case when day >= ${splitOn ?? DAYS + 1}::int then 2 else 1 end)::numeric, 4) as price
          from generate_series(0, ${DAYS - 1}::int) as day
        ) as days
        where extract(isodow from at + interval '7 hours') < 6
      `);
    }
  });

  const random = createRandom(7);
  const units = new Map<string, number>();
  const traded = catalog.slice(0, tradedCount);
  let cash = 0;
  const rows = Array.from({ length: transactionCount }, (_, index): typeof transactions.$inferInsert => {
    const day = Math.floor(index * (DAYS - 1) / transactionCount);
    const about = { userId, occurredAt: new Date(firstDay + day * DAY_MS + 3 * 3_600_000 + (index % 500) * 1_000), idempotencyKey: randomUUID(), metadata: index % 3 === 0 ? { notes: `Catatan ke-${index}` } : {} };
    const record = (type: string, cashAmount: number, rest: Partial<typeof transactions.$inferInsert> = {}) => {
      cash += cashAmount;
      return { ...about, type, cashAmount: cashAmount.toFixed(2), grossAmount: Math.abs(cashAmount).toFixed(2), ...rest };
    };
    if (cash < 3_000_000 || index % 60 === 0) return record("cash_deposit", 25_000_000);
    const instrument = traded[Math.floor(random() * traded.length)]!;
    const { id, assetClass, splitOn } = instrument;
    const isFund = assetClass.endsWith("_fund");
    const [step, price, chance] = [assetClass === "equity" ? 100 : isFund ? 0.0001 : 1, Number(priceOn(instrument, day).toFixed(4)), random()];
    // Kept in the units of after the split, which only those who bought before it have twice as many of.
    const scale = splitOn !== null && day < splitOn ? 2 : 1;
    const held = (units.get(id) ?? 0) / scale;
    const trade = (type: string, quantity: number, sign: 1 | -1) => {
      const [gross, fee] = [Number((quantity * price).toFixed(2)), assetClass === "equity" ? Number((quantity * price * 0.002).toFixed(2)) : 0];
      units.set(id, (units.get(id) ?? 0) - sign * quantity * scale);
      return record(type, sign * gross - fee, { instrumentId: id, quantity: quantity.toFixed(4), unitPrice: String(price), grossAmount: gross.toFixed(2), feeAmount: fee.toFixed(2) });
    };
    const part = Math.floor(held * 0.3 / step) * step;
    if (chance < 0.2 && part >= step) return trade(isFund ? "redemption" : "sell", part, 1);
    if (chance < 0.28 && held > 0 && !isFund) return record(assetClass === "equity" ? "dividend" : "coupon", Number((held * price * 0.01).toFixed(2)), { instrumentId: id });
    const quantity = Math.max(1, Math.floor((300_000 + random() * 900_000) / price / step)) * step;
    return trade(isFund ? "subscription" : "buy", quantity, -1);
  });
  await withUserTransaction(db, { userId, actorType: "user", traceId: randomUUID() }, async (transaction) => {
    for (let start = 0; start < rows.length; start += 1_000) await transaction.insert(transactions).values(rows.slice(start, start + 1_000));
  });
  return {
    instrumentIds: catalog.map(({ id }) => id),
    held: traded.filter(({ id }) => (units.get(id) ?? 0) > 1).map(({ id, assetClass }) => ({ id, assetClass })),
  };
}

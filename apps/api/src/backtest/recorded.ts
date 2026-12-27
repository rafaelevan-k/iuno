import { addDays, createSource, momentOn, type InstrumentHistory, type ListingVersion, type MarketSource, type Payout, type Price, type SourceGap } from "@iuno/backtest";
import type { AssetClass } from "@iuno/contracts";
import type { CorporateActionRow, MarketHistory, PriceRow } from "@iuno/db";
import { parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";

import { toUnitActions } from "../instruments/corporate-actions.js";
import { factsOf } from "../instruments/service.js";
import { jakartaDateOf } from "../jakarta-time.js";

type InstrumentRow = MarketHistory["instruments"][number];

/** The morning after, when every closing price and fund value is out. */
const PUBLISHED_BY_HOUR = 9;
const publishedBy = (date: string) => momentOn(addDays(date, 1), PUBLISHED_BY_HOUR);
const inUnits = (value: string) => parseDecimal(value, UNIT_PRICE_FRACTION_DIGITS);

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group === undefined) groups.set(keyOf(item), [item]);
    else group.push(item);
  }
  return groups;
}

/**
 * Prices that were imported long after their day were public on that day, so the
 * first one of a day counts from the next morning. What came after it is a
 * correction, and nobody could know that before it was received.
 */
export function toPrices(rows: readonly PriceRow[]): Price[] {
  const days = groupBy(rows, ({ asOf }) => jakartaDateOf(asOf));
  return [...days].flatMap(([date, all]) => {
    // Only the last moment of a day counts, as in the app.
    const last = Math.max(...all.map(({ asOf }) => asOf.getTime()));
    return all.filter(({ asOf }) => asOf.getTime() === last).map(({ asOf, receivedAt, unitPrice }, index): Price => {
      const received = receivedAt < asOf ? asOf : receivedAt;
      return { date, unitPrice: inUnits(unitPrice), knownAt: index > 0 || received < publishedBy(date) ? received : publishedBy(date) };
    });
  });
}

/**
 * The catalog only has the facts as they are now. They count from the day on
 * which somebody looked them up, because nobody noted what they were before.
 */
function toVersions(row: InstrumentRow, prices: readonly Price[]): ListingVersion[] {
  const nothing = factsOf({ ...row, metadataVerifiedOn: null });
  const lastDay = prices.at(-1)?.date ?? jakartaDateOf(row.updatedAt);
  const endedOn = row.status === "active" ? null : row.status === "matured" && row.maturityDate !== null ? row.maturityDate : addDays(lastDay, 1);
  const changes: (Readonly<{ on: string } & Partial<Pick<ListingVersion, "status" | "facts" | "verifiedOn">>>)[] = [{ on: prices[0]?.date ?? jakartaDateOf(row.createdAt) }];
  if (row.metadataVerifiedOn !== null) changes.push({ on: row.metadataVerifiedOn, facts: factsOf(row), verifiedOn: row.metadataVerifiedOn });
  if (endedOn !== null) changes.push({ on: endedOn, status: row.status });
  const versions: ListingVersion[] = [];
  for (const { on, ...change } of changes.sort((left, right) => left.on < right.on ? -1 : left.on > right.on ? 1 : 0)) {
    versions.push({ status: "active", facts: nothing, verifiedOn: null, ...versions.at(-1), ...change, knownAt: momentOn(on) });
  }
  return versions;
}

const toPayouts = (actions: readonly CorporateActionRow[]): Payout[] => actions.flatMap(({ principalPerUnit, effectiveDate }) =>
  principalPerUnit === null ? [] : [{ paidOn: effectiveDate, knownAt: momentOn(effectiveDate), amountPerUnit: inUnits(principalPerUnit), isLast: true }]);

function findGaps(instruments: readonly InstrumentRow[], prices: readonly PriceRow[]): SourceGap[] {
  const has = (test: (row: InstrumentRow) => boolean) => instruments.some(test);
  return [
    "facts_without_history",
    ...(has(({ assetClass }) => !assetClass.endsWith("_fund")) ? ["no_dividends"] as const : []),
    ...(prices.some(({ asOf, receivedAt }) => receivedAt > publishedBy(jakartaDateOf(asOf))) ? ["publication_assumed"] as const : []),
    ...(has(({ status }) => status !== "active" && status !== "matured") ? ["ended_at_last_price"] as const : []),
  ];
}

/** The prices and facts of the database, as a backtest may see them. Undefined without any price. */
export function toRecordedMarket({ instruments, prices, actions }: MarketHistory): MarketSource | undefined {
  if (prices.length === 0) return undefined;
  const pricesOf = groupBy(prices, ({ instrumentId }) => instrumentId);
  const actionsOf = groupBy(actions, ({ instrumentId }) => instrumentId);
  return createSource({
    origin: "recorded",
    name: "Harga tercatat",
    gaps: findGaps(instruments, prices),
    instruments: instruments.map((row): InstrumentHistory => {
      const own = toPrices(pricesOf.get(row.id) ?? []);
      const changes = actionsOf.get(row.id) ?? [];
      return {
        id: row.id, assetClass: row.assetClass as AssetClass, symbol: row.symbol, name: row.name, issuer: row.issuerOrManager,
        versions: toVersions(row, own),
        prices: own,
        unitActions: toUnitActions(changes).map(({ effectiveAt, unitsBefore, unitsAfter, fractionRule }) => ({ effectiveDate: jakartaDateOf(new Date(effectiveAt)), knownAt: new Date(effectiveAt), unitsBefore, unitsAfter, fractionRule })),
        payouts: toPayouts(changes),
      };
    }),
  });
}

/** The first day on which anything could have been bought: nothing is judged before its facts were looked up. */
export function findStart({ instruments }: MarketHistory, market: MarketSource): string | undefined {
  const [first] = instruments.flatMap(({ metadataVerifiedOn }) => metadataVerifiedOn ?? []).sort();
  return first === undefined ? undefined : first > market.from ? first : market.from;
}

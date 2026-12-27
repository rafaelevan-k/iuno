import { parseDecimal } from "@iuno/domain/decimal";
import { isSingleCompany } from "@iuno/domain/eligibility";
import { addMonths, wholeMonthsUntil } from "@iuno/domain/goals";
import { calculateLotsValue, calculateOrderFee, isBoughtByAmount, type InstrumentClass } from "@iuno/domain/instruments";
import type { PerformanceDay } from "@iuno/domain/analytics";
import { applyUnitAction, calculateUnitsValue, QUANTITY_FRACTION_DIGITS, QUANTITY_SCALE, UNIT_PRICE_SCALE } from "@iuno/domain/portfolio";
import type { ExposureLimits } from "@iuno/domain/allocation";
import { addDays, dateOf, laterOf, momentOn, weekdaysBetween } from "./days.js";
import { valueHoldings, type Investor, type Portfolio } from "./investor.js";
import type { Listing, MarketView, PointInTimeMarket } from "./market.js";
import type { Advice, PlacedOrder, Strategy } from "./strategies.js";

/** Decisions are made in the evening, when the closing prices are known. */
const DECISION_HOUR = 20;
/** An order that has no price by then is called off. */
const ORDER_VALID_DAYS = 14;
const PERCENT = 100;

/** What an order did not keep to. Checked here once more, because the policy must not be the judge of itself. */
export type Violation = "not_for_sale" | "risk" | "horizon" | "asset_class_limit" | "issuer_limit";

export type Purchase = Readonly<{ decidedOn: string; boughtOn: string; instrumentId: string; assetClass: InstrumentClass; grossMinor: bigint; feeMinor: bigint }>;

/** One month: how things stood before the new money came, and what was decided with it. */
export type Step = Readonly<{
  on: string;
  action: string;
  rankings: Advice["rankings"];
  orders: readonly Readonly<{ instrumentId: string; violations: readonly Violation[] }>[];
  /** Half the sum of the distances between the shares and their targets, in percentage points. Null without holdings. */
  targetGap: number | null;
  /** Prices alone can push a share over its limit. */
  isOverLimit: boolean;
  /** Of what is held, weighted by value; in percent a year. */
  annualCost: number | null;
}>;

export type Run = Readonly<{
  strategyId: string;
  investorId: string;
  days: readonly PerformanceDay[];
  steps: readonly Step[];
  purchases: readonly Purchase[];
  /** Orders that could not be carried out anymore. */
  cancelled: number;
}>;

export type SimulationOptions = Readonly<{
  investor: Investor;
  strategy: Strategy;
  /** Limits against which every strategy is judged. */
  limits: ExposureLimits;
  from: string;
  to: string;
}>;

type Pending = Readonly<{ order: PlacedOrder; decidedOn: string }>;
type Values = ReturnType<typeof valueHoldings>;

const shareOf = (partMinor: bigint, wholeMinor: bigint) => wholeMinor === 0n ? 0 : Number(partMinor) / Number(wholeMinor) * PERCENT;
const sum = <Item>(items: Iterable<Item>, value: (item: Item) => bigint) => { let total = 0n; for (const item of items) total += value(item); return total; };

function addUp(values: Values) {
  const classes = new Map<InstrumentClass, bigint>();
  const issuers = new Map<string, bigint>();
  for (const { listing: { assetClass, issuer }, valueMinor } of values) {
    classes.set(assetClass, (classes.get(assetClass) ?? 0n) + valueMinor);
    if (isSingleCompany(assetClass) && issuer !== null) issuers.set(issuer, (issuers.get(issuer) ?? 0n) + valueMinor);
  }
  return { classes, issuers };
}

/** The shares that are over a limit. */
function findExcess(values: Values, wholeMinor: bigint, { maxAssetClassExposure, maxIssuerExposure }: ExposureLimits) {
  const { classes, issuers } = addUp(values);
  const isOver = (valueMinor: bigint, limit: string | undefined) => limit !== undefined && Number(limit) < PERCENT && shareOf(valueMinor, wholeMinor) > Number(limit);
  return {
    classes: new Set([...classes].filter(([assetClass, valueMinor]) => isOver(valueMinor, maxAssetClassExposure[assetClass])).map(([assetClass]) => assetClass)),
    issuers: new Set([...issuers].filter(([, valueMinor]) => isOver(valueMinor, maxIssuerExposure)).map(([issuer]) => issuer)),
  };
}

function measureGap(values: Values, cashMinor: bigint, target: Investor["targetAllocation"]): number | null {
  if (values.length === 0) return null;
  const { classes } = addUp(values);
  const wholeMinor = sum(classes.values(), (value) => value) + cashMinor;
  const held = new Map<string, bigint>([...classes, ["cash", cashMinor]]);
  const names = new Set([...held.keys(), ...Object.keys(target)]);
  return [...names].reduce((total, name) => total + Math.abs(shareOf(held.get(name) ?? 0n, wholeMinor) - Number(target[name as InstrumentClass] ?? "0")), 0) / 2;
}

function measureAnnualCost(values: Values): number | null {
  const wholeMinor = sum(values, ({ valueMinor }) => valueMinor);
  if (wholeMinor === 0n) return null;
  return values.reduce((total, { listing: { facts }, valueMinor }) => total + shareOf(valueMinor, wholeMinor) / PERCENT * Number(facts.fees?.annualPercent ?? 0), 0);
}

function checkOrders(view: MarketView, investor: Investor, limits: ExposureLimits, before: Values, cashMinor: bigint, orders: readonly PlacedOrder[]): Step["orders"] {
  const { today } = view;
  const neededBy = addMonths(today, investor.horizonMonths);
  const bought = orders.map(({ instrumentId, grossMinor }) => ({ listing: view.listing(instrumentId), valueMinor: grossMinor }));
  const excess = findExcess([...before, ...bought], sum(before, ({ valueMinor }) => valueMinor) + cashMinor, limits);
  return bought.map(({ listing: { id, status, assetClass, issuer, facts } }) => {
    const isTooLong = facts.horizonMonthsMinimum === null || facts.horizonMonthsMinimum > wholeMonthsUntil(today, neededBy)
      || facts.liquidity === null || addMonths(today, facts.liquidity.lockUpMonths) > neededBy || (facts.liquidity.access === "at_maturity" && (facts.maturityDate ?? "9999-12-31") > neededBy);
    const checks: Record<Violation, boolean> = {
      not_for_sale: status !== "active",
      risk: facts.riskLevel === null || facts.riskLevel > investor.maxInstrumentRiskLevel,
      horizon: isTooLong,
      asset_class_limit: excess.classes.has(assetClass),
      issuer_limit: isSingleCompany(assetClass) && issuer !== null && excess.issuers.has(issuer),
    };
    return { instrumentId: id, violations: (Object.keys(checks) as Violation[]).filter((violation) => checks[violation]) };
  });
}

/** What the order comes to at the price at which it is carried out; null when the money or the price does not allow it anymore. */
function carryOut({ grossMinor, quantityMicros }: PlacedOrder, { assetClass, facts }: Listing, unitPrice: bigint, cashMinor: bigint) {
  if (facts.fees === null || facts.lotSize === null) return null;
  const lotMicros = parseDecimal(facts.lotSize, QUANTITY_FRACTION_DIGITS);
  if (isBoughtByAmount(assetClass)) {
    const feeMinor = calculateOrderFee(facts.fees.buy, grossMinor);
    const lots = (grossMinor * QUANTITY_SCALE * UNIT_PRICE_SCALE) / (lotMicros * unitPrice);
    return grossMinor + feeMinor > cashMinor || lots === 0n ? null : { grossMinor, feeMinor, quantityMicros: lots * lotMicros };
  }
  // The price rose by more than was kept aside: buy fewer.
  for (let lots = quantityMicros / lotMicros; lots > 0n; lots -= 1n) {
    const gross = calculateLotsValue(lots, lotMicros, unitPrice);
    const feeMinor = calculateOrderFee(facts.fees.buy, gross);
    if (gross + feeMinor <= cashMinor) return { grossMinor: gross, feeMinor, quantityMicros: lots * lotMicros };
  }
  return null;
}

/**
 * Lives through every weekday once. A decision sees the market as it was known
 * that evening, and its orders get the first price for a later day.
 */
export function simulate(market: PointInTimeMarket, { investor, strategy, limits, from, to }: SimulationOptions): Run {
  let cashMinor = 0n;
  const units = new Map<string, bigint>();
  let pending: Pending[] = [];
  let cancelled = 0;
  const days: PerformanceDay[] = [];
  const steps: Step[] = [];
  const purchases: Purchase[] = [];
  let yesterday = addDays(from, -1);

  for (const today of weekdaysBetween(from, to)) {
    const view = market.at(momentOn(today, DECISION_HOUR));
    const isNew = (date: string, knownAt: Date) => { const day = laterOf(date, dateOf(knownAt)); return day > yesterday && day <= today; };

    for (const [id, quantityMicros] of [...units]) {
      let quantity = quantityMicros;
      for (const action of view.unitActions(id)) {
        if (isNew(action.effectiveDate, action.knownAt)) quantity = applyUnitAction(quantity, { ...action, instrumentId: id, effectiveAt: momentOn(action.effectiveDate).toISOString() });
      }
      units.set(id, quantity);
      for (const { paidOn, knownAt, amountPerUnit, isLast } of view.payouts(id)) {
        if (!isNew(paidOn, knownAt)) continue;
        cashMinor += calculateUnitsValue(quantity, amountPerUnit);
        if (isLast) units.delete(id);
      }
    }

    pending = pending.filter(({ order, decidedOn }) => {
      const listing = view.listing(order.instrumentId);
      const isChanged = view.unitActions(order.instrumentId).some(({ effectiveDate }) => effectiveDate > decidedOn && effectiveDate <= today);
      if (listing.status !== "active" || isChanged || addDays(decidedOn, ORDER_VALID_DAYS) < today) { cancelled += 1; return false; }
      const price = view.firstPriceAfter(order.instrumentId, decidedOn);
      if (price === undefined) return true;
      const bought = carryOut(order, listing, price.unitPrice, cashMinor);
      if (bought === null) { cancelled += 1; return false; }
      cashMinor -= bought.grossMinor + bought.feeMinor;
      units.set(order.instrumentId, (units.get(order.instrumentId) ?? 0n) + bought.quantityMicros);
      purchases.push({ decidedOn, boughtOn: today, instrumentId: order.instrumentId, assetClass: listing.assetClass, grossMinor: bought.grossMinor, feeMinor: bought.feeMinor });
      return false;
    });

    // On the day it begins, and then on the first weekday of every month.
    const depositsMinor = days.length > 0 && today.slice(0, 7) === yesterday.slice(0, 7) ? 0n : investor.monthlyContributionMinor;
    const portfolio = (): Portfolio => ({ cashMinor, units });
    if (depositsMinor > 0n) {
      const before = valueHoldings(view, portfolio());
      const { classes, issuers } = findExcess(before, sum(before, ({ valueMinor }) => valueMinor) + cashMinor, limits);
      const targetGap = measureGap(before, cashMinor, investor.targetAllocation);
      // Whatever is left of last month was too old to be carried out.
      cancelled += pending.length;
      cashMinor += depositsMinor;
      const { action, orders, rankings } = strategy.advise({ view, investor, portfolio: portfolio() });
      steps.push({ on: today, action, rankings, orders: checkOrders(view, investor, limits, before, cashMinor, orders), targetGap, isOverLimit: classes.size + issuers.size > 0, annualCost: measureAnnualCost(before) });
      pending = orders.map((order) => ({ order, decidedOn: today }));
    }
    days.push({ date: today, valueMinor: sum(valueHoldings(view, portfolio()), ({ valueMinor }) => valueMinor) + cashMinor, depositsMinor, withdrawalsMinor: 0n });
    yesterday = today;
  }
  return { strategyId: strategy.id, investorId: investor.id, days, steps, purchases, cancelled };
}

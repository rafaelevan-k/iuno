import { addMonths, daysBetween } from "../internal/calendar.js";

export type BondTerms = Readonly<{
  /** Percent of the principal a year, such as 6.25. */
  couponPercent: number;
  couponsPerYear: 1 | 2 | 4 | 12;
  maturityDate: string;
}>;

export type BondFigures = {
  /** All as ratios, so 0.0625 is 6.25%. */
  yieldToMaturity: number;
  /** Macaulay: the average time in years until the money comes back, weighted by its value. */
  durationYears: number;
  /** Change of the value when yields rise by one percentage point. */
  rateRiseEffect: number;
};

/** Outside of these a price or a coupon is almost certainly wrong. */
const [LOWEST_YIELD, HIGHEST_YIELD] = [-0.5, 2];
const ONE_PERCENTAGE_POINT = 0.01;

type Schedule = { couponsLeft: number; /** Part of a coupon period until the next coupon. */ untilNext: number };

function findSchedule({ couponsPerYear, maturityDate }: BondTerms, settledOn: string): Schedule {
  const period = 12 / couponsPerYear;
  let couponsLeft = 0;
  // Counted from the maturity date each time, so the 31st does not shift.
  while (addMonths(maturityDate, -couponsLeft * period) > settledOn) couponsLeft += 1;
  const previous = addMonths(maturityDate, -couponsLeft * period);
  const next = addMonths(maturityDate, -(couponsLeft - 1) * period);
  return { couponsLeft, untilNext: daysBetween(settledOn, next) / daysBetween(previous, next) };
}

/** What each payment per 100 of principal is worth at this yield, with its moment in years. */
function presentValues({ couponPercent, couponsPerYear }: BondTerms, { couponsLeft, untilNext }: Schedule, annualYield: number) {
  const rate = annualYield / couponsPerYear;
  const coupon = couponPercent / couponsPerYear;
  return Array.from({ length: couponsLeft }, (_, index) => {
    const periods = untilNext + index;
    const amount = coupon + (index === couponsLeft - 1 ? 100 : 0);
    // With one payment left the market counts simple interest.
    const discount = couponsLeft === 1 ? 1 / (1 + periods * rate) : (1 + rate) ** -periods;
    return { years: periods / couponsPerYear, value: amount * discount };
  });
}

const total = (values: readonly { value: number }[]) => values.reduce((sum, { value }) => sum + value, 0);

/** What the bond yields at this price; null when no sensible yield fits. */
function solveYield(terms: BondTerms, cleanPercent: number, settledOn: string) {
  if (!(cleanPercent > 0)) throw new RangeError("cleanPercent must be positive");
  if (settledOn >= terms.maturityDate) throw new RangeError("settledOn must be before the maturity date");
  const schedule = findSchedule(terms, settledOn);
  const accrued = (terms.couponPercent / terms.couponsPerYear) * (1 - schedule.untilNext);
  const paid = cleanPercent + accrued;
  const valueAt = (annualYield: number) => total(presentValues(terms, schedule, annualYield));

  // The value only falls as the yield rises, so halving finds the yield.
  let [low, high] = [LOWEST_YIELD, HIGHEST_YIELD];
  if (valueAt(low) < paid || valueAt(high) > paid) return null;
  while (high - low > 1e-12) {
    const middle = (low + high) / 2;
    if (valueAt(middle) > paid) low = middle;
    else high = middle;
  }
  const yieldToMaturity = (low + high) / 2;
  const values = presentValues(terms, schedule, yieldToMaturity);
  const durationYears = values.reduce((sum, { years, value }) => sum + years * value, 0) / total(values);
  return { yieldToMaturity, durationYears, paid, valueAt };
}

/**
 * `cleanPercent` is the price in percent of the principal, without the interest
 * since the last coupon. The yield is a nominal one that compounds at each
 * coupon, which is how bonds are quoted. Null when no sensible yield fits.
 */
export function calculateBondFigures(terms: BondTerms, cleanPercent: number, settledOn: string): BondFigures | null {
  const solved = solveYield(terms, cleanPercent, settledOn);
  if (solved === null) return null;
  const { yieldToMaturity, durationYears, paid, valueAt } = solved;
  return { yieldToMaturity, durationYears, rateRiseEffect: valueAt(yieldToMaturity + ONE_PERCENTAGE_POINT) / paid - 1 };
}

/**
 * How much the clean price changes, as a ratio, when the yield changes by
 * `rateChange` (0.01 is one percentage point). Every payment is valued again:
 * the duration alone would be too far off for a large change.
 */
export function calculateRateEffect(terms: BondTerms, cleanPercent: number, settledOn: string, rateChange: number): { durationYears: number; change: number } | null {
  const solved = solveYield(terms, cleanPercent, settledOn);
  if (solved === null) return null;
  const { yieldToMaturity, durationYears, paid, valueAt } = solved;
  return { durationYears, change: rateChange === 0 ? 0 : (valueAt(yieldToMaturity + rateChange) - paid) / cleanPercent };
}

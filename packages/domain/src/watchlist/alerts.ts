import { adjustUnitPrice, type UnitAction } from "../portfolio/unit-actions.js";

const DAY_MS = 86_400_000;
/** The same alert is not told again within this time, however often it comes and goes. */
export const ALERT_REPEAT_DAYS = 7;

export type AlertType = "price_target" | "stale_price" | "review_due";

export type PriceTarget = Readonly<{
  /** `below` waits for a price to buy at, `above` for one to sell at. */
  direction: "below" | "above";
  /** In the units that existed at `setAt`, with the fraction digits of a unit price. */
  unitPrice: bigint;
  setAt: Date;
}>;

export type WatchedPrice = Readonly<{
  /** In the units of today. */
  unitPrice: bigint;
  quality: "valid" | "warning" | "stale";
}>;

/** The target in the units of today, so that a split does not look like a fall. */
export function targetToday({ unitPrice, setAt }: PriceTarget, actions: readonly UnitAction[], now: Date): bigint {
  return adjustUnitPrice(unitPrice, { pricedAt: setAt, wantedAt: now }, actions);
}

export function hasReachedTarget(unitPrice: bigint, target: Readonly<{ direction: PriceTarget["direction"]; unitPrice: bigint }>): boolean {
  return target.direction === "below" ? unitPrice <= target.unitPrice : unitPrice >= target.unitPrice;
}

/** How far the price has to move from here to the target, in hundredths of a percent; negative is down. */
export function changeToTargetBps(unitPrice: bigint, targetPrice: bigint): bigint {
  if (unitPrice <= 0n) throw new RangeError("A price is more than zero");
  return ((targetPrice - unitPrice) * 10_000n) / unitPrice;
}

export type AlertCondition = Readonly<{
  type: AlertType;
  /** What the alert is about. Another target or date makes it another alert. */
  subject: string;
  /** Undefined when the data cannot tell. */
  holds: boolean | undefined;
}>;

/** What is true about one watched instrument at this moment. Always answers for every type. */
export function findAlertConditions({ target, price, reviewOn, today }: Readonly<{
  /** `unitPrice` is in the units of today; `subject` stays the same after a split. */
  target: Readonly<{ direction: PriceTarget["direction"]; unitPrice: bigint; subject: string }> | null;
  price: WatchedPrice | null;
  reviewOn: string | null;
  today: string;
}>): AlertCondition[] {
  return [
    {
      type: "price_target",
      subject: target?.subject ?? "",
      // Only a price without doubts may start or end this one.
      holds: target === null ? false : price?.quality === "valid" ? hasReachedTarget(price.unitPrice, target) : undefined,
    },
    { type: "stale_price", subject: "", holds: price?.quality === "stale" },
    { type: "review_due", subject: reviewOn ?? "", holds: reviewOn !== null && reviewOn <= today },
  ];
}

export type AlertState = Readonly<{
  subject: string;
  activeSince: Date;
  /** Null while it is active. */
  resolvedAt: Date | null;
  lastNotifiedAt: Date;
}>;

/**
 * Follows an alert from one check to the next. A price that swings around its
 * target ends and restarts the alert, but only tells about it again after
 * `ALERT_REPEAT_DAYS`.
 */
export function updateAlert(
  known: AlertState | undefined,
  { subject, holds }: Pick<AlertCondition, "subject" | "holds">,
  now: Date,
): { state: AlertState | undefined; notify: boolean } {
  const isSame = known?.subject === subject;
  if (holds !== true) {
    const isOver = known !== undefined && known.resolvedAt === null && (holds === false || !isSame);
    return { state: isOver ? { ...known, resolvedAt: now } : known, notify: false };
  }
  if (known === undefined || !isSame) {
    return { state: { subject, activeSince: now, resolvedAt: null, lastNotifiedAt: now }, notify: true };
  }
  const activeSince = known.resolvedAt === null ? known.activeSince : now;
  const wasTold = known.lastNotifiedAt >= activeSince;
  const notify = !wasTold && now.getTime() - known.lastNotifiedAt.getTime() >= ALERT_REPEAT_DAYS * DAY_MS;
  return { state: { subject, activeSince, resolvedAt: null, lastNotifiedAt: notify ? now : known.lastNotifiedAt }, notify };
}

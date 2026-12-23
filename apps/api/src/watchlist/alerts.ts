import { AlertTypeSchema, type AlertType } from "@iuno/contracts";
import { listWatchingUserIds, WatchlistRepository, type CatalogInstrumentRow, type InstrumentRepository, type IunoDatabase, type NotificationRepository, type WatchlistItemRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";
import { describePriceQuality, type PriceMaxAge } from "@iuno/domain/prices";
import { findAlertConditions, targetToday, updateAlert, type AlertCondition, type PriceTarget } from "@iuno/domain/watchlist";

import { toUnitActions } from "../instruments/corporate-actions.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { describeDay, describePrice } from "../wording.js";

const toUnits = (price: string) => parseDecimal(price, UNIT_PRICE_FRACTION_DIGITS);
const fromUnits = (price: bigint) => formatDecimal(price, UNIT_PRICE_FRACTION_DIGITS);

/** The target of a watched instrument in the units of today; null without one. */
export function readTarget({ targetDirection, targetPrice, targetSetAt }: Pick<WatchlistItemRow, "targetDirection" | "targetPrice" | "targetSetAt">, actions: readonly UnitAction[], now: Date) {
  if (targetDirection === null || targetPrice === null || targetSetAt === null) return null;
  const direction = targetDirection as PriceTarget["direction"];
  const unitPrice = toUnits(targetPrice);
  return { direction, unitPrice: targetToday({ direction, unitPrice, setAt: targetSetAt }, actions, now), subject: `${direction} ${fromUnits(unitPrice)}` };
}

type Watched = { item: WatchlistItemRow; instrument: CatalogInstrumentRow; actions: readonly UnitAction[] };

function wordsFor(type: AlertType, { item, instrument: { name, price }, actions }: Watched, now: Date): { title: string; message: string } {
  const priceDay = price === null ? "" : describeDay(jakartaDateOf(price.asOf));
  if (type === "review_due") {
    return { title: "Saatnya meninjau", message: `${name} dijadwalkan untuk ditinjau pada ${describeDay(item.reviewOn ?? "")}.` };
  }
  if (type === "stale_price") {
    return { title: "Harga belum diperbarui", message: `Harga terakhir ${name} dari ${priceDay}. Catat harga terbaru supaya instrumen ini tetap bisa dipantau.` };
  }
  const target = readTarget(item, actions, now);
  if (target === null || price === null) throw new Error("A target cannot be reached without a target and a price");
  return {
    title: "Target harga tercapai",
    message: `Harga ${name} ${describePrice(price.unitPrice)} pada ${priceDay}. Targetmu ${describePrice(fromUnits(target.unitPrice))} atau ${target.direction === "below" ? "kurang" : "lebih"}.`,
  };
}

/** Compares everything that one user watches with what is known now. Call inside `withWatchlistTransaction`. */
export async function checkAlerts(
  { watchlist, catalog, notifications }: { watchlist: WatchlistRepository; catalog: InstrumentRepository; notifications: NotificationRepository },
  { maxAge, now }: { maxAge?: PriceMaxAge | undefined; now: Date },
): Promise<void> {
  const items = await watchlist.list();
  const ids = items.map(({ instrumentId }) => instrumentId);
  const instruments = new Map((await catalog.getMany(ids)).map((instrument) => [instrument.id, instrument]));
  const actions = toUnitActions(await watchlist.listCorporateActions(ids));
  const known = await watchlist.listAlerts();

  const update = async (instrumentId: string, { type, ...condition }: AlertCondition, watched?: Watched) => {
    const before = known.find((alert) => alert.instrumentId === instrumentId && alert.type === type);
    const { state, notify } = updateAlert(before, condition, now);
    if (state !== undefined && state !== before) {
      const { subject, activeSince, resolvedAt, lastNotifiedAt } = state;
      await watchlist.saveAlert({ instrumentId, type, subject, activeSince, resolvedAt, lastNotifiedAt });
    }
    if (notify && watched !== undefined) await notifications.add({ type, instrumentId, createdAt: now, ...wordsFor(type, watched, now) });
  };

  for (const item of items) {
    const instrument = instruments.get(item.instrumentId);
    if (instrument === undefined) continue;
    const watched = { item, instrument, actions: actions.filter(({ instrumentId }) => instrumentId === item.instrumentId) };
    const conditions = findAlertConditions({
      target: readTarget(item, watched.actions, now),
      price: instrument.price && { unitPrice: toUnits(instrument.price.unitPrice), quality: describePriceQuality({ ...instrument.price, assetClass: instrument.assetClass }, now, maxAge) },
      reviewOn: item.reviewOn,
      today: jakartaDateOf(now),
    });
    for (const condition of conditions) await update(item.instrumentId, condition, watched);
  }
  // What is no longer watched has nothing left to warn about.
  for (const { instrumentId, type, subject } of known.filter((alert) => !ids.includes(alert.instrumentId))) {
    await update(instrumentId, { type: AlertTypeSchema.parse(type), subject, holds: false });
  }
}

/** For new prices and for each new day. Doing it twice tells nothing twice. */
export async function checkEveryAlert(db: IunoDatabase, { traceId, signal, ...options }: { traceId: string; signal?: AbortSignal; maxAge?: PriceMaxAge | undefined }): Promise<void> {
  for (const userId of await listWatchingUserIds(db)) {
    if (signal?.aborted) return;
    await new WatchlistRepository(db, userId).withWatchlistTransaction({ traceId, actorType: "system" }, (repositories) => checkAlerts(repositories, { ...options, now: new Date() }));
  }
}

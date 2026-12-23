import {
  AlertTypeSchema,
  MAX_WATCHLIST_ITEMS,
  PROBLEM_CODES,
  type CreateWatchlistItem,
  type ReplaceWatchlistItem,
  type Watchlist,
  type WatchlistItem,
} from "@iuno/contracts";
import type { AlertRow, CatalogInstrumentRow, InstrumentRepository, WatchlistItemRecord, WatchlistItemRow, WatchlistRepository } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { changeToTargetBps, hasReachedTarget } from "@iuno/domain/watchlist";

import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { toUnitActions } from "../instruments/corporate-actions.js";
import { toInstrument } from "../instruments/service.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { checkAlerts, readTarget } from "./alerts.js";

const PERCENT_FRACTION_DIGITS = 2;
const YIELD_FRACTION_DIGITS = 4;
const canonical = (value: string, digits: number) => formatDecimal(parseDecimal(value, digits), digits);

const invalidField = (field: string, message: string) =>
  new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);

function toRecord({ reason, note, targetPrice, targetYield, reviewOn }: ReplaceWatchlistItem, before: WatchlistItemRow | undefined, now: Date): WatchlistItemRecord {
  // An overdue item can still be changed without choosing another date.
  if (reviewOn !== null && reviewOn !== before?.reviewOn && reviewOn < jakartaDateOf(now)) {
    throw invalidField("reviewOn", "Tanggal tinjau tidak boleh sudah lewat.");
  }
  return {
    reason,
    note,
    targetDirection: targetPrice?.direction ?? null,
    targetPrice: targetPrice?.unitPrice ?? null,
    // What the user sends is in the units that they see today.
    targetSetAt: targetPrice === null ? null : now,
    targetYield,
    reviewOn,
  };
}

function describeTarget(item: WatchlistItemRow, price: CatalogInstrumentRow["price"], actions: readonly UnitAction[], now: Date): WatchlistItem["targetPrice"] {
  const target = readTarget(item, actions, now);
  if (target === null) return null;
  const current = price === null ? null : parseDecimal(price.unitPrice, UNIT_PRICE_FRACTION_DIGITS);
  return {
    direction: target.direction,
    unitPrice: formatDecimal(target.unitPrice, UNIT_PRICE_FRACTION_DIGITS),
    reached: current === null ? null : hasReachedTarget(current, target),
    changeNeededPercent: current === null ? null : formatDecimal(changeToTargetBps(current, target.unitPrice), PERCENT_FRACTION_DIGITS),
  };
}

export class WatchlistService {
  constructor(
    private readonly watchlist: WatchlistRepository,
    private readonly catalog: InstrumentRepository,
    private readonly priceMaxAge?: PriceMaxAge,
  ) {}

  async list(): Promise<Watchlist> {
    const items = await this.describe(await this.watchlist.list());
    const names = new Intl.Collator("id", { sensitivity: "base", numeric: true });
    return { items: items.sort((one, other) => names.compare(one.instrument.name, other.instrument.name) || one.id.localeCompare(other.id)) };
  }

  async get(id: string): Promise<WatchlistItem> {
    return this.describeOne(await this.find(this.watchlist, id));
  }

  async create({ instrumentId, ...input }: CreateWatchlistItem, context: MutationContext): Promise<WatchlistItem> {
    const now = new Date();
    const record = toRecord(input, undefined, now);
    const created = await this.watchlist.withWatchlistTransaction(context, async (repositories) => {
      const { watchlist, catalog } = repositories;
      const instrument = await catalog.get(instrumentId);
      if (instrument === undefined) throw invalidField("instrumentId", "Instrumen tidak ditemukan.");
      const items = await watchlist.list();
      if (items.some((item) => item.instrumentId === instrument.id)) throw new ApiError(PROBLEM_CODES.portfolioConflict, `${instrument.name} sudah ada di watchlist.`);
      if (items.length >= MAX_WATCHLIST_ITEMS) throw new ApiError(PROBLEM_CODES.portfolioConflict, `Watchlist paling banyak berisi ${MAX_WATCHLIST_ITEMS} instrumen. Hapus salah satu dulu.`);
      const item = await watchlist.create({ ...record, instrumentId: instrument.id });
      await checkAlerts(repositories, { maxAge: this.priceMaxAge, now });
      return item;
    });
    return this.describeOne(created);
  }

  async replace(id: string, input: ReplaceWatchlistItem, context: MutationContext): Promise<WatchlistItem> {
    const now = new Date();
    const updated = await this.watchlist.withWatchlistTransaction(context, async (repositories) => {
      const existing = await this.find(repositories.watchlist, id);
      assertIfMatch(context.ifMatch, existing);
      const item = await repositories.watchlist.replace(id, toRecord(input, existing, now));
      await checkAlerts(repositories, { maxAge: this.priceMaxAge, now });
      return item;
    });
    if (updated === undefined) throw new Error("The watchlist item was not returned");
    return this.describeOne(updated);
  }

  async remove(id: string, context: MutationContext): Promise<void> {
    await this.watchlist.withWatchlistTransaction(context, async (repositories) => {
      assertIfMatch(context.ifMatch, await this.find(repositories.watchlist, id));
      await repositories.watchlist.remove(id);
      await checkAlerts(repositories, { maxAge: this.priceMaxAge, now: new Date() });
    });
  }

  private async find(watchlist: WatchlistRepository, id: string): Promise<WatchlistItemRow> {
    const item = await watchlist.get(id);
    if (item === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Instrumen ini tidak ada di watchlist.");
    return item;
  }

  private async describeOne(row: WatchlistItemRow): Promise<WatchlistItem> {
    const [item] = await this.describe([row]);
    if (item === undefined) throw new Error("The watchlist item was not mapped");
    return item;
  }

  private async describe(rows: WatchlistItemRow[]): Promise<WatchlistItem[]> {
    if (rows.length === 0) return [];
    const now = new Date();
    const ids = rows.map(({ instrumentId }) => instrumentId);
    const instruments = new Map((await this.catalog.getMany(ids)).map((instrument) => [instrument.id, instrument]));
    const actions = toUnitActions(await this.watchlist.listCorporateActions(ids));
    const alerts = await this.watchlist.listAlerts();
    return rows.map((row) => {
      const instrument = instruments.get(row.instrumentId);
      if (instrument === undefined) throw new Error("A watched instrument was not found");
      return {
        id: row.id,
        version: row.version,
        instrument: toInstrument(instrument, this.priceMaxAge),
        reason: row.reason,
        note: row.note,
        targetPrice: describeTarget(row, instrument.price, actions.filter(({ instrumentId }) => instrumentId === row.instrumentId), now),
        targetYield: row.targetYield === null ? null : canonical(row.targetYield, YIELD_FRACTION_DIGITS),
        reviewOn: row.reviewOn,
        alerts: toActiveAlerts(alerts.filter(({ instrumentId }) => instrumentId === row.instrumentId)),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }
}

const toActiveAlerts = (alerts: AlertRow[]): WatchlistItem["alerts"] => AlertTypeSchema.options.flatMap((type) =>
  alerts.filter((alert) => alert.type === type && alert.resolvedAt === null).map(({ activeSince }) => ({ type, since: activeSince.toISOString() })));

export type WatchlistOperations = Pick<WatchlistService, "list" | "get" | "create" | "replace" | "remove">;

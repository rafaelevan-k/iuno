import { DEFAULT_FETCH_POLICY, fetchFromProvider, pausedUntil, ProviderFetchError, type FetchPolicy } from "@iuno/data-adapters";
import { DataFetchRepository, findLatestPrices, listUserIds, PriceRepository, WatchlistRepository, type DataFetchRecord, type IunoDatabase } from "@iuno/db";
import type { PricedAssetClass } from "@iuno/domain/prices";
import { log, recordMetric, withSpan } from "@iuno/telemetry/node";

import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { PriceService } from "../prices/service.js";
import type { PriceSource } from "./providers.js";

/** By now the exchange has closed and delayed sources know the last price, in Jakarta. */
export const PRICES_FINAL_HOUR = 17;
const HOUR_MS = 3_600_000;

export type PriceRefreshOptions = {
  db: IunoDatabase;
  /** In order of preference. */
  sources: readonly PriceSource[];
  policy?: FetchPolicy;
  now?: () => Date;
};

/**
 * Asks the automatic sources for every price that is not from today. Running it
 * again only asks for what is still missing.
 */
export async function refreshPrices({ db, sources, policy = DEFAULT_FETCH_POLICY, now = () => new Date() }: PriceRefreshOptions, context: { traceId: string; signal: AbortSignal }): Promise<void> {
  if (sources.length === 0) return;
  const fetches = new DataFetchRepository(db);
  for (const userId of await listUserIds(db)) {
    const prices = new PriceRepository(db, userId);
    const service = new PriceService(prices);
    const instruments = (await prices.listPricedInstruments()).filter(({ assetClass }) => assetClass !== "cash");
    const held = new Set(await prices.listHeldInstrumentIds());
    const watched = new Set((await new WatchlistRepository(db, userId).list()).map(({ instrumentId }) => instrumentId));
    const importanceOf = (id: string) => (held.has(id) ? 2 : watched.has(id) ? 1 : 0);
    for (const { provider, callsPerDay } of sources) {
      const today = jakartaDateOf(now());
      const latest = new Map((await findLatestPrices(db, instruments.map(({ id }) => id))).map(({ instrumentId, asOf }) => [instrumentId, jakartaDateOf(asOf)]));
      const offered = instruments.filter(({ assetClass }) => provider.capabilities.assetClasses.includes(assetClass as PricedAssetClass));
      let wanted = offered.filter(({ id }) => (latest.get(id) ?? "") < today);
      if (callsPerDay !== undefined) {
        const final = new Date(startOfJakartaDate(today).getTime() + PRICES_FINAL_HOUR * HOUR_MS);
        const isFinal = now() >= final;
        const answered = new Set(await fetches.listAnsweredSince(provider.name, isFinal ? final : startOfJakartaDate(today)));
        const midnight = new Date(now().toISOString().slice(0, 10));
        // During trading, enough calls stay for the closing prices.
        const left = callsPerDay - await fetches.countSince(provider.name, midnight) - (isFinal ? 0 : offered.length);
        wanted = offered
          .filter(({ id }) => !answered.has(id))
          .sort((one, other) => importanceOf(other.id) - importanceOf(one.id))
          .slice(0, Math.max(left, 0));
      }
      for (const { id, symbol, name, assetClass } of wanted) {
        if (context.signal.aborted) return;
        // Read each time: the failures of this very run count as well.
        const state = (await fetches.listProviderStates()).find((candidate) => candidate.provider === provider.name);
        if (pausedUntil(state, now()) !== null) break;
        const results = await fetchOne(id);
        await fetches.add(results);
        for (const { outcome, reason } of results) {
          recordMetric("price.fetch", 1, { provider: provider.name, assetClass, outcome });
          if (outcome === "failed") log("price_fetch_failed", { provider: provider.name, assetClass, errorCode: reason ?? undefined });
        }
        // The source wants to be left alone; the next one would be refused too.
        if (results.some(({ reason }) => reason === "RATE_LIMITED")) break;

        async function fetchOne(instrumentId: string): Promise<DataFetchRecord[]> {
          const about = { provider: provider.name, instrumentId };
          let records;
          try {
            records = await withSpan("price_fetch", { provider: provider.name, assetClass }, () => fetchFromProvider(provider, { instrumentId, symbol, name, assetClass: assetClass as PricedAssetClass },
              // Each attempt would cost a call, and the next hour tries again anyway.
              callsPerDay === undefined ? policy : { ...policy, attempts: 1 }, context.signal));
          } catch (error) {
            const failure = error instanceof ProviderFetchError ? error.failure : "UNAVAILABLE";
            // Not knowing one instrument says nothing about the source itself.
            return [{ ...about, outcome: failure === "UNKNOWN_INSTRUMENT" ? "held" : "failed", reason: failure, rawPayload: null }];
          }
          if (records.length === 0) return [{ ...about, outcome: "failed", reason: "BAD_RESPONSE", rawPayload: null }];
          const outcomes = await service.storeFetched(provider, instrumentId, records, context);
          return records.map((raw, index): DataFetchRecord => ({ ...about, rawPayload: raw.payload, outcome: outcomes[index]?.outcome ?? "held", reason: outcomes[index] === undefined ? "UNREADABLE" : outcomes[index].reason }));
        }
      }
    }
  }
}

/** Measures how old the prices are that portfolios are valued with: the oldest of each asset class. */
export async function measurePriceAges(db: IunoDatabase, now = new Date()): Promise<void> {
  const oldest = new Map<string, number>();
  for (const userId of await listUserIds(db)) {
    const prices = new PriceRepository(db, userId);
    const held = new Set(await prices.listHeldInstrumentIds());
    const classes = new Map((await prices.listPricedInstruments()).filter(({ id }) => held.has(id)).map(({ id, assetClass }) => [id, assetClass]));
    for (const { instrumentId, asOf } of await findLatestPrices(db, [...classes.keys()])) {
      const assetClass = classes.get(instrumentId) ?? "";
      oldest.set(assetClass, Math.max(oldest.get(assetClass) ?? 0, (now.getTime() - asOf.getTime()) / HOUR_MS));
    }
  }
  for (const [assetClass, hours] of oldest) recordMetric("price.age", hours, { assetClass });
}

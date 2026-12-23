import { DEFAULT_FETCH_POLICY, fetchFromProvider, pausedUntil, ProviderFetchError, type AutomaticPriceProvider, type FetchPolicy } from "@iuno/data-adapters";
import { DataFetchRepository, findLatestPrices, PriceRepository, type DataFetchRecord, type IunoDatabase } from "@iuno/db";
import type { PricedAssetClass } from "@iuno/domain/prices";

import { jakartaDateOf } from "../jakarta-time.js";
import { PriceService } from "../prices/service.js";

export type PriceRefreshOptions = {
  db: IunoDatabase;
  /** In order of preference. */
  providers: readonly AutomaticPriceProvider[];
  policy?: FetchPolicy;
};

/**
 * Asks the automatic sources for every price that is not from today. Running it
 * again only asks for what is still missing.
 */
export async function refreshPrices({ db, providers, policy = DEFAULT_FETCH_POLICY }: PriceRefreshOptions, context: { traceId: string; signal: AbortSignal }): Promise<void> {
  if (providers.length === 0) return;
  const fetches = new DataFetchRepository(db);
  for (const userId of await fetches.listUserIds()) {
    const prices = new PriceRepository(db, userId);
    const service = new PriceService(prices);
    const instruments = (await prices.listPricedInstruments()).filter(({ assetClass }) => assetClass !== "cash");
    for (const provider of providers) {
      const today = jakartaDateOf(new Date());
      const latest = new Map((await findLatestPrices(db, instruments.map(({ id }) => id))).map(({ instrumentId, asOf }) => [instrumentId, jakartaDateOf(asOf)]));
      const wanted = instruments.filter(({ id, assetClass }) =>
        provider.capabilities.assetClasses.includes(assetClass as PricedAssetClass) && (latest.get(id) ?? "") < today);
      for (const { id, symbol, name, assetClass } of wanted) {
        if (context.signal.aborted) return;
        // Read each time: the failures of this very run count as well.
        const state = (await fetches.listProviderStates()).find((candidate) => candidate.provider === provider.name);
        if (pausedUntil(state, new Date()) !== null) break;
        await fetches.add(await fetchOne(id));

        async function fetchOne(instrumentId: string): Promise<DataFetchRecord[]> {
          const about = { provider: provider.name, instrumentId };
          let records;
          try {
            records = await fetchFromProvider(provider, { instrumentId, symbol, name, assetClass: assetClass as PricedAssetClass }, policy, context.signal);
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

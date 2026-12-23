import { HeldPriceReasonSchema, ProviderFailureSchema, type DataSourceOverview } from "@iuno/contracts";
import { pausedUntil } from "@iuno/data-adapters";
import { findLatestPrices, type DataFetchRepository, type IunoDatabase, type PriceRepository } from "@iuno/db";
import { staleBefore, type PriceMaxAge } from "@iuno/domain/prices";

import { jakartaDateOf } from "../jakarta-time.js";
import { AUTOMATIC_PRICE_PROVIDERS } from "./providers.js";

export interface DataSourceOperations {
  overview(): Promise<DataSourceOverview>;
}

export class DataSourceService implements DataSourceOperations {
  constructor(
    private readonly db: IunoDatabase,
    private readonly prices: PriceRepository,
    private readonly fetches: DataFetchRepository,
    private readonly maxAge: PriceMaxAge,
    private readonly providerNames: readonly string[] = AUTOMATIC_PRICE_PROVIDERS.map(({ name }) => name),
  ) {}

  async overview(): Promise<DataSourceOverview> {
    const now = new Date();
    const states = new Map((await this.fetches.listProviderStates()).map((state) => [state.provider, state]));
    const instruments = (await this.prices.listPricedInstruments()).filter(({ assetClass }) => assetClass !== "cash");
    const latest = new Map((await findLatestPrices(this.db, instruments.map(({ id }) => id))).map((price) => [price.instrumentId, price]));
    return {
      providers: this.providerNames.map((name) => {
        const state = states.get(name);
        const until = pausedUntil(state, now);
        return {
          name,
          status: state === undefined ? "not_asked_yet" : until !== null ? "paused" : state.failuresInARow > 0 ? "failing" : "working",
          lastSuccessAt: state?.lastSuccessAt?.toISOString() ?? null,
          lastFailureAt: state?.lastFailureAt?.toISOString() ?? null,
          lastFailure: ProviderFailureSchema.nullable().catch(null).parse(state?.lastFailure ?? null),
          pausedUntil: until?.toISOString() ?? null,
        };
      }),
      prices: {
        trackedCount: instruments.length,
        outdated: instruments.flatMap(({ id, name, assetClass }): DataSourceOverview["prices"]["outdated"] => {
          const price = latest.get(id);
          if (price === undefined) return [{ instrumentId: id, name, status: "missing", latestDate: null }];
          return price.asOf < staleBefore(assetClass, now, this.maxAge) ? [{ instrumentId: id, name, status: "stale", latestDate: jakartaDateOf(price.asOf) }] : [];
        }),
        held: (await this.fetches.listHeld()).map(({ instrumentId, instrumentName, provider, reason, receivedAt }) => ({
          instrumentId, name: instrumentName, provider, reason: HeldPriceReasonSchema.catch("UNREADABLE").parse(reason), receivedAt: receivedAt.toISOString(),
        })),
      },
    };
  }
}

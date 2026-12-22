import type { PricedAssetClass } from "@iuno/domain/prices";

export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** One record exactly as the source gave it, with all that `normalize` needs to read it again later. */
export type RawPrice = Readonly<{
  /** The source's own ID for the record, if it has one. */
  recordId: string | null;
  payload: Readonly<Record<string, JsonValue>>;
}>;

export type PriceField = "instrument" | "date" | "unitPrice";

export type NormalizedPrice = Readonly<{
  /** How the source names the instrument; `id` is Iuno's own, when the source knows it. */
  instrument: Readonly<{ id: string | null; symbol: string | null; name: string | null }>;
  /** Start of the day in Jakarta that the price is for, as an ISO time in UTC. Null when it cannot be read. */
  asOf: string | null;
  /** Price or NAV of one unit in rupiah, as a plain decimal string. Null when it cannot be read. */
  unitPrice: string | null;
  /** Where the price was published, for people to read. */
  source: string;
  /** Every value that is null has a reason here. */
  issues: readonly Readonly<{ field: PriceField | null; message: string }>[];
}>;

export type ProviderCapabilities = Readonly<{
  /** Whether it can fetch by itself, or only passes on what a person gave it. */
  automatic: boolean;
  assetClasses: readonly PricedAssetClass[];
}>;

/**
 * A source of prices. `fetch` may reach the outside world and is the only part
 * that may fail; `normalize` is pure and copes with any payload, because a
 * source can change its format at any time.
 */
export interface PriceProvider<Request> {
  readonly name: string;
  /** Changes with every change in how payloads are read. */
  readonly normalizationVersion: string;
  readonly capabilities: ProviderCapabilities;
  fetch(request: Request, signal?: AbortSignal): Promise<readonly RawPrice[]>;
  normalize(raw: RawPrice): NormalizedPrice;
}

/** The request itself cannot be answered, such as a file without a price column. */
export class ProviderRequestError extends Error {
  constructor(readonly problems: readonly Readonly<{ field: string | null; message: string }>[]) {
    super(problems[0]?.message ?? "The request cannot be answered");
    this.name = "ProviderRequestError";
  }
}

export const ALL_ASSET_CLASSES: readonly PricedAssetClass[] = [
  "money_market_fund", "bond_fund", "equity_fund", "government_bond", "corporate_bond", "equity",
];

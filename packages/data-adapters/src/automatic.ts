import type { PricedAssetClass } from "@iuno/domain/prices";

import { type PriceProvider, type RawPrice } from "./provider.js";

/** One instrument whose newest price is wanted. */
export type LatestPriceRequest = Readonly<{
  /** Put it into the payload, so that `normalize` says which instrument the price is for. */
  instrumentId: string;
  symbol: string | null;
  name: string;
  assetClass: PricedAssetClass;
}>;

/** A source that Iuno asks by itself, without a person looking at the answer first. */
export type AutomaticPriceProvider = PriceProvider<LatestPriceRequest>;

/** Safe to store and to show, unlike what the source itself says. */
export type ProviderFailure =
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "RATE_LIMITED"
  | "UNAUTHORIZED"
  /** The source answered, but not in a form that can be read. */
  | "BAD_RESPONSE"
  /** The source is fine; it does not know this instrument. */
  | "UNKNOWN_INSTRUMENT";

const WORTH_RETRYING: ReadonlySet<ProviderFailure> = new Set(["TIMEOUT", "UNAVAILABLE"]);

export class ProviderFetchError extends Error {
  constructor(readonly failure: ProviderFailure) {
    super(failure);
    this.name = "ProviderFetchError";
  }
}

export type FetchPolicy = Readonly<{
  /** For one attempt. */
  timeoutMs: number;
  attempts: number;
  /** Before the second attempt; doubles for each one after it. */
  waitMs: number;
}>;

export const DEFAULT_FETCH_POLICY: FetchPolicy = { timeoutMs: 10_000, attempts: 2, waitMs: 1_000 };

/**
 * Asks a source and gives up after a while. It throws nothing but a
 * `ProviderFetchError`: another error could quote the address with its key.
 */
export async function fetchFromProvider(
  provider: AutomaticPriceProvider,
  request: LatestPriceRequest,
  policy: FetchPolicy = DEFAULT_FETCH_POLICY,
  signal?: AbortSignal,
): Promise<readonly RawPrice[]> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetchOnce(provider, request, policy.timeoutMs, signal);
    } catch (error) {
      const failure = error instanceof ProviderFetchError ? error.failure : "UNAVAILABLE";
      if (attempt >= policy.attempts || !WORTH_RETRYING.has(failure) || signal?.aborted) throw new ProviderFetchError(failure);
      await new Promise((resolve) => setTimeout(resolve, policy.waitMs * 2 ** (attempt - 1)));
    }
  }
}

async function fetchOnce(provider: AutomaticPriceProvider, request: LatestPriceRequest, timeoutMs: number, signal?: AbortSignal) {
  const limit = AbortSignal.timeout(timeoutMs);
  const combined = signal === undefined ? limit : AbortSignal.any([limit, signal]);
  // A provider that ignores the signal must not hold up the others.
  const stopped = new Promise<never>((_resolve, reject) => {
    const stop = () => reject(new ProviderFetchError("TIMEOUT"));
    if (combined.aborted) stop();
    else combined.addEventListener("abort", stop, { once: true });
  });
  return Promise.race([provider.fetch(request, combined), stopped]);
}

/** After this many failures in a row, a source is left alone for a while. */
const FAILURES_UNTIL_PAUSE = 3;
const PAUSE_MS = 60 * 60 * 1_000;

/**
 * Until when a source is left alone; null when it may be asked. After the pause
 * one failure is enough to start the next one.
 */
export function pausedUntil(state: Readonly<{ failuresInARow: number; lastFailureAt: Date | null }> | undefined, now: Date): Date | null {
  if (state === undefined || state.lastFailureAt === null || state.failuresInARow < FAILURES_UNTIL_PAUSE) return null;
  const until = new Date(state.lastFailureAt.getTime() + PAUSE_MS);
  return until > now ? until : null;
}

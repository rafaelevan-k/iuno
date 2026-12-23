import { describe, expect, it, vi } from "vitest";

import { fetchFromProvider, pausedUntil, ProviderFetchError, type AutomaticPriceProvider } from "./automatic.js";

const request = { instrumentId: "1", symbol: "IUNO", name: "Iuno Nusantara", assetClass: "equity" } as const;
const policy = { timeoutMs: 30, attempts: 3, waitMs: 1 };
const providerThat = (fetch: AutomaticPriceProvider["fetch"]) => ({ fetch: vi.fn(fetch) }) as unknown as AutomaticPriceProvider;
const failureOf = (promise: Promise<unknown>) => promise.then(() => "none", (error: unknown) => (error instanceof ProviderFetchError ? error.failure : "other"));

describe("asking a source of prices", () => {
  it("tries again after a passing failure", async () => {
    const provider = providerThat(vi.fn().mockRejectedValueOnce(new ProviderFetchError("UNAVAILABLE")).mockResolvedValue([{ recordId: null, payload: {} }]));
    expect(await fetchFromProvider(provider, request, policy)).toHaveLength(1);
    expect(provider.fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up on a source that never answers, even when it ignores the signal", async () => {
    const provider = providerThat(() => new Promise(() => undefined));
    expect(await failureOf(fetchFromProvider(provider, request, policy))).toBe("TIMEOUT");
    expect(provider.fetch).toHaveBeenCalledTimes(3);
  });

  it.each(["RATE_LIMITED", "UNAUTHORIZED", "BAD_RESPONSE", "UNKNOWN_INSTRUMENT"] as const)("does not repeat a request that failed with %s", async (failure) => {
    const provider = providerThat(async () => { throw new ProviderFetchError(failure); });
    expect(await failureOf(fetchFromProvider(provider, request, policy))).toBe(failure);
    expect(provider.fetch).toHaveBeenCalledTimes(1);
  });

  it("never passes on what an error says, because it could contain the key", async () => {
    const provider = providerThat(async () => { throw new Error("https://prices.example/?api_token=secret"); });
    const error = await fetchFromProvider(provider, request, policy).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderFetchError);
    expect(`${String(error)} ${JSON.stringify(error)} ${(error as Error).stack} ${String((error as Error).cause)}`).not.toContain("secret");
  });

  it("stops when the job is over", async () => {
    const provider = providerThat(() => new Promise(() => undefined));
    const controller = new AbortController();
    const asked = failureOf(fetchFromProvider(provider, request, { ...policy, timeoutMs: 60_000 }, controller.signal));
    controller.abort();
    expect(await asked).toBe("TIMEOUT");
    expect(provider.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("pausing a source", () => {
  const lastFailureAt = new Date("2026-12-23T10:00:00Z");
  it("leaves it alone for an hour after three failures in a row", () => {
    const state = { failuresInARow: 3, lastFailureAt };
    expect(pausedUntil(state, new Date("2026-12-23T10:59:59Z"))).toEqual(new Date("2026-12-23T11:00:00Z"));
    expect(pausedUntil(state, new Date("2026-12-23T11:00:00Z"))).toBeNull();
    expect(pausedUntil({ ...state, failuresInARow: 2 }, lastFailureAt)).toBeNull();
    expect(pausedUntil(undefined, lastFailureAt)).toBeNull();
  });
});

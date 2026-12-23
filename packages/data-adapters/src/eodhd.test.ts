import { describe, expect, it, vi } from "vitest";

import { ProviderFetchError } from "./automatic.js";
import { createEodhdProvider } from "./eodhd.js";
import { describePriceProvider } from "./testing/contract.js";

const API_KEY = "test-key-123";
/** The form of a real answer for a US share on 22 December 2026, with an Indonesian code and price. */
const QUOTE = { code: "IUNO.JK", timestamp: 1_797_930_000, gmtoffset: 0, open: 8_100, high: 8_200, low: 8_050, close: 8_175, volume: 32_176_324, previousClose: 8_125, change: 50, change_p: 0.615 };
const instrument = { instrumentId: "9b2f3c1e-0000-4000-8000-000000000001", symbol: "IUNO", name: "Iuno Nusantara", assetClass: "equity" } as const;
const answering = (body: unknown, status = 200) => vi.fn<typeof fetch>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const providerFor = (request: typeof fetch) => createEodhdProvider({ apiKey: API_KEY, request });

describePriceProvider(providerFor(answering(QUOTE)), {
  request: instrument,
  prices: [{ instrument: { id: instrument.instrumentId, symbol: null, name: null }, asOf: "2026-12-21T17:00:00.000Z", unitPrice: "8175", source: "EODHD (tertunda 15–20 menit)" }],
});

describe("EODHD", () => {
  const failureOf = async (request: typeof fetch, symbol: string | null = "IUNO") => {
    const error: unknown = await providerFor(request).fetch({ ...instrument, symbol }).catch((caught: unknown) => caught);
    expect(`${String(error)} ${(error as Error).stack ?? ""} ${String((error as Error).cause)}`).not.toContain(API_KEY);
    return error instanceof ProviderFetchError ? error.failure : error;
  };

  it("asks for the share on the Indonesian exchange", async () => {
    const request = answering(QUOTE);
    await providerFor(request).fetch({ ...instrument, symbol: " iuno.jk " });
    expect(request).toHaveBeenCalledWith(`https://eodhd.com/api/real-time/IUNO.JK?api_token=${API_KEY}&fmt=json`, expect.anything());
  });

  it.each([[401, "UNAUTHORIZED"], [403, "UNAUTHORIZED"], [404, "UNKNOWN_INSTRUMENT"], [402, "RATE_LIMITED"], [429, "RATE_LIMITED"], [500, "UNAVAILABLE"]])("reads status %i as %s", async (status, failure) => {
    expect(await failureOf(answering(`Not for ${API_KEY}`, status))).toBe(failure);
  });

  it("does not spend a call on a code that no share has", async () => {
    const request = answering(QUOTE);
    for (const symbol of [null, "", "IU", "../user", "IUNO?x=1"]) expect(await failureOf(request, symbol)).toBe("UNKNOWN_INSTRUMENT");
    expect(request).not.toHaveBeenCalled();
  });

  it("hides the address when the network fails, and never archives the key", async () => {
    expect(await failureOf(vi.fn<typeof fetch>(async (url) => { throw new TypeError(`fetch failed: ${String(url)}`); }))).toBe("UNAVAILABLE");
    expect(await failureOf(answering({ ...QUOTE, note: API_KEY }))).toBe("BAD_RESPONSE");
    expect(await failureOf(answering("<html>Maintenance</html>"))).toBe("BAD_RESPONSE");
    expect(await failureOf(answering("9".repeat(10_001)))).toBe("BAD_RESPONSE");
  });

  it.each([
    ["no trade yet", { close: "NA", timestamp: "NA" }, ["date", "unitPrice"]],
    ["a price of zero", { close: 0 }, ["unitPrice"]],
    ["another share", { code: "LAIN.JK" }, ["instrument"]],
    ["another exchange", { code: "IUNO.US" }, ["instrument"]],
  ])("does not make up a price for %s", async (_name, change, fields) => {
    const provider = providerFor(answering({ ...QUOTE, ...change }));
    const [raw] = await provider.fetch(instrument);
    expect(provider.normalize(raw!).issues.map(({ field }) => field)).toEqual(fields);
  });
});

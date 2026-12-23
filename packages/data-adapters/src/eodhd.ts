import { jakartaDayOf, readDate } from "@iuno/domain/imports";
import { z } from "zod";

import { ProviderFetchError, type AutomaticPriceProvider, type ProviderFailure } from "./automatic.js";
import { readPrice } from "./manual.js";
import type { JsonValue, NormalizedPrice } from "./provider.js";

const BASE_URL = "https://eodhd.com/api/real-time";
/** The Indonesian exchange, whose prices are in rupiah. */
const EXCHANGE = "JK";
/** Shown next to every price, so nobody takes it for a live one. */
const SOURCE = "EODHD (tertunda 15–20 menit)";
const SYMBOL = /^[A-Z][A-Z0-9]{3,5}$/;
/** One quote takes less than 300 characters. */
const MAX_RESPONSE_LENGTH = 10_000;

const FAILURES: Readonly<Record<number, ProviderFailure>> = {
  401: "UNAUTHORIZED",
  // The key is valid, but not for this exchange.
  403: "UNAUTHORIZED",
  404: "UNKNOWN_INSTRUMENT",
  // 402: the calls of the day are used up; 429: too many within a minute.
  402: "RATE_LIMITED",
  429: "RATE_LIMITED",
};

const text = z.string().catch("");
const PayloadSchema = z.object({
  instrumentId: text,
  symbol: text,
  quote: z.object({ code: text, timestamp: z.number().int().positive().max(9_999_999_999).nullable().catch(null), close: z.number().nullable().catch(null) }).catch({ code: "", timestamp: null, close: null }),
});

/**
 * Share prices of the Indonesian exchange, 15 to 20 minutes late. EODHD only
 * takes its key in the address, so no address may leave this function.
 */
export function createEodhdProvider({ apiKey, request = fetch }: { apiKey: string; request?: typeof fetch }): AutomaticPriceProvider {
  return {
    name: "eodhd",
    normalizationVersion: "eodhd@1",
    capabilities: { automatic: true, assetClasses: ["equity"] },

    async fetch({ instrumentId, symbol }, signal) {
      const code = (symbol ?? "").trim().toUpperCase().replace(/\.JK$/, "");
      // A failed lookup costs a call as well, so an impossible code is not sent.
      if (!SYMBOL.test(code)) throw new ProviderFetchError("UNKNOWN_INSTRUMENT");
      const query = new URLSearchParams({ api_token: apiKey, fmt: "json" });
      let body: string;
      try {
        const response = await request(`${BASE_URL}/${code}.${EXCHANGE}?${query}`, { redirect: "error", ...(signal ? { signal } : {}) });
        if (!response.ok) throw new ProviderFetchError(FAILURES[response.status] ?? "UNAVAILABLE");
        body = await response.text();
      } catch (error) {
        throw error instanceof ProviderFetchError ? error : new ProviderFetchError("UNAVAILABLE");
      }
      // Whatever is returned here gets archived.
      if (body.length > MAX_RESPONSE_LENGTH || body.includes(apiKey)) throw new ProviderFetchError("BAD_RESPONSE");
      let quote: JsonValue;
      try {
        quote = JSON.parse(body) as JsonValue;
      } catch {
        throw new ProviderFetchError("BAD_RESPONSE");
      }
      return [{ recordId: null, payload: { instrumentId, symbol: code, quote } }];
    },

    normalize({ payload }) {
      const { instrumentId, symbol, quote } = PayloadSchema.parse(payload);
      const issues: NormalizedPrice["issues"][number][] = [];
      const isAnswer = symbol !== "" && quote.code === `${symbol}.${EXCHANGE}`;
      if (instrumentId === "" || !isAnswer) issues.push({ field: "instrument", message: "Jawaban EODHD bukan untuk saham yang diminta." });
      // Shares without a trade yet have "NA" here.
      const day = quote.timestamp === null ? undefined : readDate(jakartaDayOf(new Date(quote.timestamp * 1_000).toISOString()), "YYYY-MM-DD").value;
      if (day === undefined) issues.push({ field: "date", message: "EODHD tidak memberi waktu harga." });
      const price = readPrice(quote.close === null ? "" : String(quote.close), "en");
      if (price.problem !== undefined) issues.push({ field: "unitPrice", message: price.problem });
      return {
        instrument: { id: isAnswer && instrumentId !== "" ? instrumentId : null, symbol: null, name: null },
        asOf: day?.occurredAt ?? null,
        unitPrice: price.value ?? null,
        source: SOURCE,
        issues,
      };
    },
  };
}

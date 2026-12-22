import { describe, expect, it } from "vitest";

import { ALL_ASSET_CLASSES, type NormalizedPrice, type PriceProvider, type RawPrice } from "../provider.js";

/** What every source of prices has to do, whatever its format is. */
export function describePriceProvider<Request>(
  provider: PriceProvider<Request>,
  example: Readonly<{ request: Request; prices: readonly Omit<NormalizedPrice, "issues">[] }>,
) {
  describe(`price provider contract: ${provider.name}`, () => {
    const check = (price: NormalizedPrice) => {
      expect(price.source).not.toBe("");
      if (price.asOf !== null) expect(price.asOf).toMatch(/^\d{4}-\d{2}-\d{2}T17:00:00\.000Z$/);
      if (price.unitPrice !== null) {
        expect(price.unitPrice).toMatch(/^(0|[1-9]\d{0,14})(\.\d{0,7}[1-9])?$/);
        expect(Number(price.unitPrice)).toBeGreaterThan(0);
      }
      const complete = price.asOf !== null && price.unitPrice !== null && Object.values(price.instrument).some((value) => value !== null);
      expect(price.issues.length === 0).toBe(complete);
      for (const { message } of price.issues) expect(message).not.toBe("");
    };

    it("describes itself", () => {
      expect(provider.name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(provider.normalizationVersion).toMatch(new RegExp(`^${provider.name}@[1-9]\\d*$`));
      expect(provider.capabilities.assetClasses.length).toBeGreaterThan(0);
      expect(ALL_ASSET_CLASSES).toEqual(expect.arrayContaining([...provider.capabilities.assetClasses]));
    });

    it("turns what it fetched into the expected prices", async () => {
      const raw = await provider.fetch(example.request);
      const prices = raw.map((record) => provider.normalize(record));
      prices.forEach(check);
      expect(prices).toEqual(example.prices.map((price) => ({ ...price, issues: [] })));
    });

    it("reads a stored record again in the same way", async () => {
      for (const raw of await provider.fetch(example.request)) {
        const stored = JSON.parse(JSON.stringify(raw)) as RawPrice;
        expect(stored).toEqual(raw);
        expect(provider.normalize(stored)).toEqual(provider.normalize(raw));
      }
    });

    it("explains what is missing from a record in another format", async () => {
      const [raw] = await provider.fetch(example.request);
      if (raw === undefined) throw new Error("The example has no records");
      const spoiled = Object.keys(raw.payload).flatMap((key) => [null, {}, "<script>", -1].map((value) => ({ ...raw.payload, [key]: value })));
      for (const payload of [{}, ...spoiled]) check(provider.normalize({ recordId: null, payload }));
      expect(provider.normalize({ recordId: null, payload: {} }).issues).not.toEqual([]);
    });
  });
}

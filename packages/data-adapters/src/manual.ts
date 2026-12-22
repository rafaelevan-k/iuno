import { readDate, readNumber } from "@iuno/domain/imports";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { z } from "zod";

import { ALL_ASSET_CLASSES, type NormalizedPrice, type PriceProvider } from "./provider.js";

export type ManualPriceRequest = Readonly<{
  instrumentId: string;
  /** Calendar date in Jakarta. */
  date: string;
  unitPrice: string;
  source: string;
}>;

const PayloadSchema = z.object({
  instrumentId: z.string().catch(""),
  date: z.string().catch(""),
  unitPrice: z.string().catch(""),
  source: z.string().catch(""),
});

/** A price that somebody typed in. */
export const manualPriceProvider: PriceProvider<ManualPriceRequest> = {
  name: "manual",
  normalizationVersion: "manual@1",
  capabilities: { automatic: false, assetClasses: ALL_ASSET_CLASSES },

  async fetch({ instrumentId, date, unitPrice, source }) {
    return [{ recordId: null, payload: { instrumentId, date, unitPrice, source } }];
  },

  normalize({ payload }) {
    const { instrumentId, date, unitPrice, source } = PayloadSchema.parse(payload);
    const issues: NormalizedPrice["issues"][number][] = [];
    const moment = readDate(date, "YYYY-MM-DD");
    const price = readPrice(unitPrice, "en");
    if (instrumentId === "") issues.push({ field: "instrument", message: "Pilih instrumennya." });
    if (moment.problem !== undefined) issues.push({ field: "date", message: moment.problem });
    if (price.problem !== undefined) issues.push({ field: "unitPrice", message: price.problem });
    return {
      instrument: { id: instrumentId || null, symbol: null, name: null },
      asOf: moment.value?.occurredAt ?? null,
      unitPrice: price.value ?? null,
      source: source.trim() || "Tidak disebutkan",
      issues,
    };
  },
};

/** A price is never zero: that means the source had nothing to say. */
export function readPrice(text: string, format: "id" | "en"): { value: string; problem?: never } | { problem: string; value?: never } {
  if (text.trim() === "") return { problem: "Harga kosong." };
  const read = readNumber(text, format, UNIT_PRICE_FRACTION_DIGITS);
  return read.value !== undefined && /^[0.]*$/.test(read.value) ? { problem: "Harga harus lebih dari nol." } : read;
}

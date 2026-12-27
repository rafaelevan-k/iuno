import { describe, expect, it } from "vitest";

import { PUSH_TEXTS } from "./push-texts.js";

/** What must not stand on a lock screen (PRD, section 17). */
const FORBIDDEN: [string, RegExp][] = [
  ["a number, so no amount, price, share, or date", /\d|%/],
  ["a currency", /\b(rp|idr|rupiah|usd|dolar)\b/i],
  ["a word for money that somebody has", /\b(saldo|kas|nominal|nilai|harga|uang|gaji|untung|rugi|imbal hasil|budget|dana)\b/i],
  ["a kind of product", /\b(saham|obligasi|sbn|reksa|etf|pasar uang|emiten|instrumen|produk|portofolio|investasi)\b/i],
  ["advice", /\b(beli|membeli|jual|menjual|tahan|simpan kas|target|rekomendasi|sebaiknya|naik|turun)\b/i],
  ["a place to fill something in", /[{}$<>]|undefined|null/],
];

describe("what stands on the lock screen", () => {
  it.each(Object.entries(PUSH_TEXTS))("says nothing private about %s", (_category, { title, body }) => {
    for (const text of [title, body]) {
      expect(text.trim()).not.toBe("");
      for (const [what, pattern] of FORBIDDEN) expect(text, what).not.toMatch(pattern);
    }
  });
});

import type { PortfolioHolding } from "@iuno/contracts";
import { describe, expect, it } from "vitest";
import { summary } from "@/test/fixtures";
import { HOLDING_ORDERS, type HoldingOrder, priceNote } from "./holdings";

const [fund] = summary.holdings as [PortfolioHolding];
const holding = (name: string, currentValue: string, unrealizedPnl = "0"): PortfolioHolding => ({ ...fund, instrument: { ...fund.instrument, name }, currentValue, unrealizedPnl });
const names = (order: HoldingOrder, holdings: PortfolioHolding[]) => [...holdings].sort(HOLDING_ORDERS[order].compare).map(({ instrument }) => instrument.name);

describe("the order of holdings", () => {
  it("compares amounts as numbers, not as text", () => {
    const holdings = [holding("sembilan", "9"), holding("sepuluh", "10.00"), holding("seratus", "100"), holding("sen", "9.5")];
    expect(names("value-desc", holdings)).toEqual(["seratus", "sepuluh", "sen", "sembilan"]);
    expect(names("value-asc", holdings)).toEqual(["sembilan", "sen", "sepuluh", "seratus"]);
  });

  it("tells apart amounts that are too large for a floating point number", () => {
    const holdings = [holding("kurang", "9007199254740992.01"), holding("lebih", "9007199254740992.02")];
    expect(names("value-desc", holdings)).toEqual(["lebih", "kurang"]);
    expect(names("value-asc", holdings)).toEqual(["kurang", "lebih"]);
  });

  it("puts losses below gains", () => {
    const holdings = [holding("rugi kecil", "1", "-2"), holding("laba", "1", "3"), holding("rugi besar", "1", "-10.5"), holding("impas", "1", "0.00")];
    expect(names("gain-desc", holdings)).toEqual(["laba", "impas", "rugi kecil", "rugi besar"]);
    expect(names("gain-asc", holdings)).toEqual(["rugi besar", "rugi kecil", "impas", "laba"]);
  });

  it("uses the name when amounts are equal, in either direction", () => {
    const holdings = [holding("Seri 10", "5.0"), holding("Seri 2", "5"), holding("Anggrek", "5.00")];
    for (const order of ["value-desc", "value-asc", "gain-desc", "name"] as const) expect(names(order, holdings)).toEqual(["Anggrek", "Seri 2", "Seri 10"]);
  });
});

it.each([
  ["valid", "harga 20 Des 2026"],
  ["warning", "harga perlu dicek, 20 Des 2026"],
  ["stale", "harga kedaluwarsa, 20 Des 2026"],
  ["unavailable", "harga transaksi 20 Des 2026"],
] as const)("names the kind of price: %s", (priceQuality, note) => expect(priceNote({ ...fund, priceQuality })).toBe(note));

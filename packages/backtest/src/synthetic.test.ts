import { RECOMMENDATION_POLICY_V1 as V1 } from "@iuno/domain/scoring";
import { describe, expect, it } from "vitest";
import { DEFAULTS, runBacktest, startAfterHistory } from "./backtest.js";
import { momentOn } from "./days.js";
import { INVESTORS } from "./investors.js";
import { PointInTimeMarket, type MarketSource } from "./market.js";
import { renderReport } from "./report.js";
import { createSyntheticMarket } from "./synthetic.js";

const PERIOD = { from: "2015-01-01", to: "2021-12-31" };
const source = createSyntheticMarket({ seed: 7, ...PERIOD });
const LATER = momentOn("2022-06-30");
const everything = (market: MarketSource) => market.listings(LATER).map(({ id, status }) => [id, status, market.prices(id, LATER).map(({ date, unitPrice }) => [date, String(unitPrice)])]);

describe("the made-up market", () => {
  it("is the same for the same seed, and another one for another", () => {
    expect(everything(createSyntheticMarket({ seed: 7, ...PERIOD }))).toEqual(everything(source));
    expect(everything(createSyntheticMarket({ seed: 8, ...PERIOD }))).not.toEqual(everything(source));
  });

  it("says that it is made up", () => {
    expect(source.origin).toBe("synthetic");
  });

  it("still has the funds that closed and the company that failed", () => {
    const ended = source.listings(LATER).filter(({ status, assetClass }) => status !== "active" && assetClass !== "government_bond");
    expect(ended.map(({ id, status }) => `${id} ${status}`)).toEqual(["pasar-uang-4 unavailable", "obligasi-3 unavailable", "saham-2 unavailable", "saham-5 unavailable", "emiten-04 delisted"]);
    // They were for sale before that, like any other.
    const early = new PointInTimeMarket(source).at(momentOn("2017-06-01", 20));
    expect(ended.every(({ id }) => early.listing(id).status === "active" && early.latestPrice(id) !== undefined)).toBe(true);
    expect(source.payouts("emiten-04", LATER)).toMatchObject([{ amountPerUnit: 0n, isLast: true }]);
  });

  it("has a split and prices that were corrected later", () => {
    expect(source.unitActions("emiten-07", LATER)).toHaveLength(1);
    const rows = source.listings(LATER).flatMap(({ id }) => source.prices(id, LATER).map(({ date }) => `${id} ${date}`));
    expect(rows.length).toBeGreaterThan(new Set(rows).size);
  });

  it("has days without any price", () => {
    const days = new Set(source.listings(LATER).flatMap(({ id }) => source.prices(id, LATER).map(({ date }) => date)));
    expect(days.has("2018-05-29") && days.has("2018-05-30")).toBe(false);
  });

  it("starts a backtest when there is history", () => {
    expect(startAfterHistory(source, 3)).toBe("2018-01-02");
  });
});

describe("the report", () => {
  const options = { ...DEFAULTS, policy: V1, investors: [INVESTORS[1]!], from: "2020-07-01", to: "2021-12-31", weightSteps: [5], trainMonths: 6, testMonths: 6 };
  const report = runBacktest([source], options);
  const text = renderReport(report);

  it("proposes nothing and says why", () => {
    expect(report.proposal).toBeNull();
    expect(text).toMatch(/\*\*Tidak ada usulan bobot baru:\*\* datanya buatan; ujinya kurang dari 3/u);
    expect(text).toContain("Kebijakan `policy-v1` tetap dipakai.");
  });

  it("says what may not be concluded before it shows any number", () => {
    expect(report.limitations).toEqual(["synthetic", "few_months", "made_up_investors"]);
    const [limits, numbers] = [text.indexOf("Harganya buatan."), text.indexOf("| Ukuran |")];
    expect(limits).toBeGreaterThan(0);
    expect(limits).toBeLessThan(numbers);
    expect(text).toContain("Keputusannya terlalu sedikit.");
  });

  it("compares with saving and with a fixed mix, with the return last", () => {
    const table = text.slice(text.indexOf("| Ukuran |"), text.indexOf("## Kepekaan bobot")).trim().split("\n");
    expect(table[0]).toBe("| Ukuran | Kebijakan policy-v1 | Menabung di pasar uang | Alokasi tetap |");
    expect(table.slice(2).map((row) => row.split(" | ")[0])).toEqual([
      "| Pembelian sesuai profil dan batas", "| Bulan dengan porsi di atas batas", "| Jarak dari target alokasi (poin)", "| Penurunan terdalam", "| Biaya beli dari setoran", "| Biaya produk per tahun", "| Peringkat yang bertahan sebulan", "| Return per tahun",
    ]);
  });

  it("tells how much every weight matters, and which could not be tried", () => {
    expect(report.sensitivity.length + report.refused.length).toBe(6);
    expect(report.sensitivity.every(({ sameOrder }) => sameOrder !== null && sameOrder > 50 && sameOrder <= 100)).toBe(true);
    expect(text).toContain("Tidak diuji karena melanggar aturan kebijakan: Kualitas +5.");
    expect(report.folds).toHaveLength(2);
    expect(text).toMatch(/\| Jan 2021–Jun 2021 \|/u);
  });

  it("only ever follows what suits the investor", () => {
    expect(report.results[0]!.strategies[0]!.measures.suitableOrders).toEqual({ middle: 100, lowest: 100, highest: 100 });
  });
});

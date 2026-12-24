import { describe, expect, it } from "vitest";

import { describeValue, type DescribedUnit } from "./describe.js";

describe("describeValue", () => {
  it.each<[string, DescribedUnit, string]>([
    ["200000", "idr", "Rp200.000"],
    ["199999.93", "idr", "Rp199.999,93"],
    ["1523.45670000", "idr", "Rp1.523,4567"],
    ["0.00000001", "idr", "Rp0,00000001"],
    ["-1500.5", "idr", "-Rp1.500,5"],
    ["0", "idr", "Rp0"],
    ["41.27", "percent", "41,27%"],
    ["60.0000", "percent", "60%"],
    ["-18.4350", "percent", "-18,44%"],
    ["-0.0049", "percent", "0%"],
    ["0.995", "percent", "1%"],
    ["6.2500", "percent_per_year", "6,25% per tahun"],
    ["-1.5", "percentage_points", "-1,5 poin persen"],
    ["4.8333", "years", "4,83 tahun"],
    ["12.3", "times", "12,3 kali"],
    ["7", "months", "7 bulan"],
    ["24", "months", "2 tahun"],
    ["0", "months", "0 bulan"],
    ["131.2804", "units", "131,2804 unit"],
    ["2026-12-24", "date", "24 Desember 2026"],
    ["5", "level", "tingkat 5 dari 7"],
    ["72.4583", null, "72,5 dari 100"],
  ])("writes %s (%s) as %s", (value, unit, words) => {
    expect(describeValue(value, unit)).toBe(words);
  });

  it("refuses something that is not a number", () => {
    expect(() => describeValue("banyak", "idr")).toThrow(RangeError);
  });
});

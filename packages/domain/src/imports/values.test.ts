import { describe, expect, it } from "vitest";

import { readAssetClass, readDate, readNumber, readTransactionType, type DateFormat, type NumberFormat } from "./values.js";

const number = (text: string, format: NumberFormat = "id", digits = 8) => {
  const { value, problem } = readNumber(text, format, digits);
  return value ?? problem;
};
const date = (text: string, format: DateFormat = "DD/MM/YYYY") => {
  const { value, problem } = readDate(text, format);
  return value?.occurredAt ?? problem;
};

describe("readNumber", () => {
  it.each([
    ["200000", "200000"],
    ["Rp 1.234.567,50", "1234567.5"],
    ["IDR 1,234,567.50", "1234567.5"],
    ["1.234,56", "1234.56"],
    ["1,234.56", "1234.56"],
    ["1.000.000,-", "1000000"],
    ["1523,4567", "1523.4567"],
    ["1523.4567", "1523.4567"],
    ["0.123", "0.123"],
    ["0,5", "0.5"],
    ["12.50", "12.5"],
    ["007", "7"],
    ["1\u00a0234", "1234"],
  ])("reads %s the same way in both formats", (text, expected) => {
    expect(number(text, "id")).toBe(expected);
    expect(number(text, "en")).toBe(expected);
  });

  it.each([["1.234", "1234", "1.234"], ["1,234", "1.234", "1234"], ["200.000", "200000", "200"], ["131,280", "131.28", "131280"]])(
    "lets the chosen format decide about %s", (text, id, en) => {
      expect(number(text, "id")).toBe(id);
      expect(number(text, "en")).toBe(en);
    });

  it.each(["1.23.4", "1,2,3", "1.234.56", "1,234,56.7", "1.234,567.8", ".5", "5,", "1,5E+05", "12a", "Rp", "--"])("refuses %s", (text) => {
    expect(readNumber(text, "id", 8).problem).toBeDefined();
  });

  it("refuses signs, too many decimals, and enormous amounts", () => {
    for (const text of ["-500", "(500)", "Rp -500", "500-"]) expect(number(text)).toContain("tanpa tanda minus");
    expect(number("1,234567", "id", 2)).toContain("lebih dari 2 angka");
    expect(number("1,230000", "id", 2)).toBe("1.23");
    expect(number("1".repeat(16))).toContain("terlalu besar");
  });
});

describe("readDate", () => {
  it("follows the chosen order of day and month", () => {
    expect(date("03/04/2026", "DD/MM/YYYY")).toBe("2026-04-02T17:00:00.000Z");
    expect(date("03/04/2026", "MM/DD/YYYY")).toBe("2026-03-03T17:00:00.000Z");
    expect(date("2026-04-03", "YYYY-MM-DD")).toBe("2026-04-02T17:00:00.000Z");
    expect(date("3-4-2026")).toBe(date("03.04.2026"));
  });

  it("reads month names in Indonesian and English", () => {
    for (const text of ["17 Agu 2026", "17-Agustus-2026", "17 Aug 2026", "17/08/2026"]) expect(date(text)).toBe("2026-08-16T17:00:00.000Z");
    expect(date("Dec 23, 2026", "MM/DD/YYYY")).toBe("2026-12-22T17:00:00.000Z");
    expect(date("23 Desember 2026")).toBe("2026-12-22T17:00:00.000Z");
  });

  it("reads times in Jakarta unless the file says otherwise", () => {
    expect(readDate("23/12/2026", "DD/MM/YYYY").value?.hasTime).toBe(false);
    expect(readDate("23/12/2026 10.30", "DD/MM/YYYY").value).toEqual({ occurredAt: "2026-12-23T03:30:00.000Z", hasTime: true });
    expect(date("23/12/2026 10:30:15 WIB")).toBe("2026-12-23T03:30:15.000Z");
    expect(date("12/23/2026 12:05 AM", "MM/DD/YYYY")).toBe("2026-12-22T17:05:00.000Z");
    expect(date("2026-12-23T10:30:00.000Z", "YYYY-MM-DD")).toBe("2026-12-23T10:30:00.000Z");
    expect(date("2026-12-23T10:30:00.5Z", "YYYY-MM-DD")).toBe("2026-12-23T10:30:00.500Z");
    expect(date("23/12/2026 10:30:15.1239 WIB")).toBe("2026-12-23T03:30:15.123Z");
    expect(date("2026-12-23 10:30 +08:00", "YYYY-MM-DD")).toBe("2026-12-23T02:30:00.000Z");
  });

  it.each(["31/02/2026", "13/25/2026", "2026-12-23", "00/01/2026", "1/1/1800", "kemarin", "23/12", "23/12/2026 25:00", "23 Foo 2026", "46014"])("refuses %s", (text) => {
    expect(readDate(text, "DD/MM/YYYY").problem).toContain("DD/MM/YYYY");
  });

  it("does not guess the century", () => {
    expect(date("23/12/26")).toContain("tahun empat angka");
  });
});

it("knows transaction types and asset classes by their usual names", () => {
  for (const [text, type] of [["BELI", "buy"], ["Jual saham/obligasi", "sell"], ["cash_deposit", "cash_deposit"], ["Setoran kas", "cash_deposit"], ["Pencairan", "redemption"]] as const) {
    expect(readTransactionType(text).value).toBe(type);
  }
  expect(readTransactionType("switching").problem).toContain('"switching"');
  expect(readAssetClass("Reksa Dana Pasar Uang").value).toBe("money_market_fund");
  expect(readAssetClass("government_bond").value).toBe("government_bond");
  expect(readAssetClass("kripto").problem).toContain("kelas aset");
});

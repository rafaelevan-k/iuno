import { describe, expect, it } from "vitest";
import { formatAge, formatDate, formatDateTime, formatMoney, formatPercent, formatPercentPoints, formatQuantity, fromJakartaInput, signOf, toJakartaInput } from "./format";

/** Intl separates "Rp" with a non-breaking space. */
const plain = (text: string | null) => text?.replaceAll("\u00a0", " ") ?? null;

describe("formatMoney", () => {
  it.each([
    ["200000.00", "Rp 200.000"],
    ["250000.5", "Rp 250.000,50"],
    ["999999999999999999.99", "Rp 999.999.999.999.999.999,99"],
    ["-12500.00", "-Rp 12.500"],
    ["-999999999999999999.99", "-Rp 999.999.999.999.999.999,99"],
    ["0", "Rp 0"],
    ["-0.00", "Rp 0"],
  ])("%s", (value, expected) => expect(plain(formatMoney(value))).toBe(expected));

  it.each([
    ["12500.00", "+Rp 12.500"],
    ["-12500.00", "-Rp 12.500"],
    ["0.00", "Rp 0"],
  ])("signed %s", (value, expected) => expect(plain(formatMoney(value, { signed: true }))).toBe(expected));

  it.each([["1523.45670000", 8, "Rp 1.523,4567"], ["1523.33333333", 4, "Rp 1.523,3333"], ["1000.50000000", 8, "Rp 1.000,50"], ["1000", 8, "Rp 1.000"], ["1523.45", 0, "Rp 1.523"]])("%s with at most %i decimals", (value, fractionDigits, expected) => expect(plain(formatMoney(value, { fractionDigits }))).toBe(expected));

  it("names another currency", () => expect(plain(formatMoney("10.50", { currency: "USD" }))).toBe("US$10,50"));
});

describe("formatPercent and formatQuantity", () => {
  it.each([["41.46", "41,46%"], ["100.00", "100%"], ["-0.18", "-0,18%"], ["0.00", "0%"]])("%s percent", (value, expected) => expect(formatPercent(value)).toBe(expected));
  it("percentage points", () => expect(formatPercentPoints("12.50")).toBe("12,5 poin persentase"));
  it("signed percent", () => expect(formatPercent("0.42", { signed: true })).toBe("+0,42%"));
  it.each([["131.280400", "131,2804"], ["9999999999999999.999999", "9.999.999.999.999.999,999999"], ["0", "0"]])("%s units", (value, expected) => expect(formatQuantity(value)).toBe(expected));
});

it("never turns a missing or broken value into a number", () => {
  for (const value of [null, undefined, "", "abc", "NaN", "1e5", "1,5"]) {
    expect([formatMoney(value), formatPercent(value), formatPercentPoints(value), formatQuantity(value), signOf(value)]).toEqual([null, null, null, null, 0]);
  }
  for (const value of [null, undefined, "", "abc"]) expect([formatDateTime(value), formatDate(value), formatAge(value)]).toEqual([null, null, null]);
});

it("reads the sign without losing small amounts", () => {
  expect(["0.01", "-0.01", "-0.00", "0"].map(signOf)).toEqual([1, -1, 0, 0]);
});

describe("dates", () => {
  it("runs outside Jakarta, so these tests cannot pass by accident", () => {
    expect(new Date("2026-12-31T17:00:00Z").getHours()).not.toBe(0);
  });

  it("changes day at midnight in Jakarta", () => {
    expect(formatDateTime("2026-12-31T16:59:59.000Z")).toBe("31 Des 2026, 23.59 WIB");
    expect(formatDateTime("2026-12-31T17:00:00.000Z")).toBe("1 Jan 2027, 00.00 WIB");
    expect(formatDate("2026-12-31T16:59:59.000Z")).toBe("31 Des 2026");
    expect(formatDate("2026-12-31T17:00:00.000Z")).toBe("1 Jan 2027");
  });

  it("counts days by the calendar in Jakarta, not by 24 hours", () => {
    const midnight = new Date("2026-12-31T17:00:00.000Z");
    expect(formatAge("2026-12-31T17:00:00.000Z", new Date("2027-01-01T16:59:59.000Z"))).toBe("hari ini");
    expect(formatAge("2026-12-31T16:59:59.000Z", midnight)).toBe("kemarin");
    expect(formatAge("2026-12-28T17:00:00.000Z", midnight)).toBe("3 hari yang lalu");
  });

  it("accepts any offset", () => expect(formatDateTime("2026-12-31T20:00:00-05:00")).toBe("1 Jan 2027, 08.00 WIB"));

  it("fills and reads a form field in Jakarta time", () => {
    expect(toJakartaInput(new Date("2026-12-31T17:30:00.000Z"))).toBe("2027-01-01T00:30");
    expect(fromJakartaInput("2027-01-01T00:30")).toBe("2026-12-31T17:30:00.000Z");
  });
});

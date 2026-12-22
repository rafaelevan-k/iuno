import { describe, expect, it } from "vitest";

import { formatDecimal, parseDecimal } from "../decimal/index.js";
import { roundDivide } from "../internal/assertions.js";
import { calculateUnitsValue, checkGrossAmount } from "./unit-price.js";

describe("calculateUnitsValue", () => {
  it("keeps NAV decimals until the final rounding", () => {
    // 131.2804 × 1523.4567 = 200000.00495468
    expect(calculateUnitsValue(131_280_400n, 152_345_670_000n)).toBe(20_000_000n);
    // Rounding the NAV to 1523.46 first would give 200000.44.
    expect(calculateUnitsValue(1_500_000n, 100_000_000_000n)).toBe(150_000n);
  });
});

describe("checkGrossAmount", () => {
  it.each([
    ["fund subscription", "131.2804", "1523.4567", "200000"],
    ["units rounded to 2 decimals", "131.28", "1523.4567", "200000"],
    ["whole units with a NAV", "132", "1523.4567", "201096.28"],
    ["units that round to a whole number", "2460", "40545.2606", "99741201"],
    ["settlement paid in whole rupiah", "1.5", "1523.4567", "2285"],
    ["equity lot", "100", "9250", "925000"],
    ["smallest unit", "0.000001", "1000", "0"],
    ["eight-decimal price", "1000", "1.12345678", "1123.46"],
  ])("accepts %s", (_name, quantity, unitPrice, grossAmount) => {
    expect(checkGrossAmount({ quantity, unitPrice, grossAmount }).matches).toBe(true);
  });

  it.each([
    ["a missing digit", "131.2804", "1523.4567", "20000"],
    ["a small typing error", "131.2804", "1523.4567", "200010"],
    ["an equity lot off by Rp1.000", "100", "9250", "926000"],
    ["an equity lot off by Rp1", "100", "9250", "925001"],
  ])("rejects %s", (_name, quantity, unitPrice, grossAmount) => {
    expect(checkGrossAmount({ quantity, unitPrice, grossAmount }).matches).toBe(false);
  });

  it("reports the expected amount for the error message", () => {
    expect(
      checkGrossAmount({ quantity: "1.5", unitPrice: "1000", grossAmount: "1600" }),
    ).toMatchObject({ matches: false, expectedGrossMinor: 150_000n });
  });

  it("accepts units a provider rounds from any amount and NAV", () => {
    // Deterministic pseudo-random inputs keep a failure reproducible.
    let seed = 20_261_222n;
    const next = (limit: bigint) => {
      seed = (seed * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % 2n ** 64n;
      return (seed >> 16n) % limit;
    };
    for (let index = 0; index < 5_000; index += 1) {
      const grossRupiah = 10_000n + next(100_000_000n);
      const navE4 = 5_000_000n + next(500_000_000n); // Rp500 – Rp50.500
      const digits = Number(2n + next(3n)); // units rounded to 2–4 decimals
      const units = roundDivide(grossRupiah * 10n ** BigInt(4 + digits), navE4);
      const input = {
        quantity: formatDecimal(units, digits),
        unitPrice: formatDecimal(navE4, 4),
        grossAmount: grossRupiah.toString(),
      };
      expect(checkGrossAmount(input), JSON.stringify(input)).toMatchObject({ matches: true });
    }
  });

  it("rejects precision beyond the supported scales", () => {
    expect(() =>
      checkGrossAmount({ quantity: "1", unitPrice: "1.123456789", grossAmount: "1" }),
    ).toThrow(RangeError);
    expect(parseDecimal("1.123456780", 8)).toBe(112_345_678n);
  });
});

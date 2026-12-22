import { describe, expect, it } from "vitest";

import { formatDecimal, parseDecimal } from "./fixed-point.js";

describe("parseDecimal", () => {
  it.each([
    ["1", 6, 1_000_000n],
    ["1.5", 6, 1_500_000n],
    ["1.50000000", 6, 1_500_000n],
    ["0.000001", 6, 1n],
    ["0.00000100", 6, 1n],
    ["1000.00", 2, 100_000n],
    ["-1000.50", 2, -100_050n],
    ["-0.50", 2, -50n],
    ["0", 2, 0n],
    ["-0.00", 2, 0n],
    ["999999999999999999.99", 2, 99_999_999_999_999_999_999n],
    ["42.000", 0, 42n],
  ])("parses %s at scale %i", (value, fractionDigits, expected) => {
    expect(parseDecimal(value, fractionDigits)).toBe(expected);
  });

  it("rejects precision that would be lost", () => {
    expect(() => parseDecimal("1.0000001", 6)).toThrow(RangeError);
    expect(() => parseDecimal("1.005", 2)).toThrow(RangeError);
  });

  it.each(["", " 1", "1.", ".5", "1e3", "1,5", "+1", "NaN", "--1"])(
    "rejects malformed value %j",
    (value) => {
      expect(() => parseDecimal(value, 2)).toThrow(RangeError);
    },
  );

  it("rejects an invalid scale", () => {
    expect(() => parseDecimal("1", -1)).toThrow(RangeError);
    expect(() => parseDecimal("1", 1.5)).toThrow(RangeError);
  });
});

describe("formatDecimal", () => {
  it.each([
    [1_500_000n, 6, "1.5"],
    [1n, 6, "0.000001"],
    [100_000n, 2, "1000"],
    [-100_050n, 2, "-1000.5"],
    [-50n, 2, "-0.5"],
    [0n, 2, "0"],
    [1_000n, 0, "1000"],
  ])("formats %s at scale %i", (value, fractionDigits, expected) => {
    expect(formatDecimal(value, fractionDigits)).toBe(expected);
  });

  it("round-trips every parsed value", () => {
    for (const value of ["0", "1", "10", "1.5", "-0.01", "-1234.56", "0.99"]) {
      expect(formatDecimal(parseDecimal(value, 2), 2)).toBe(value);
    }
  });
});

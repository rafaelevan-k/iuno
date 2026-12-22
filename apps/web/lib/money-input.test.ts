import { describe, expect, it } from "vitest";
import { formatMoneyInput, readPastedMoney, readTypedMoney } from "./money-input";

describe("a typed amount", () => {
  it.each([
    ["", "", ""],
    ["0", "0", "0"],
    ["2200000", "2200000", "2.200.000"],
    ["2.2000", "22000", "22.000"],
    ["05", "5", "5"],
    ["1500,", "1500", "1.500,"],
    ["1.500,5", "1500.5", "1.500,5"],
    ["1.500,00", "1500.00", "1.500,00"],
    [",5", "0.5", "0,5"],
    ["12a3", "123", "123"],
    // More digits than a floating point number can hold.
    ["123456789012345678", "123456789012345678", "123.456.789.012.345.678"],
  ])("reads %j as %j and shows %j", (typed, value, text) => {
    expect(readTypedMoney(typed)).toEqual({ value, text });
  });

  it.each(["1,505", "1,5,0", "2.2,00.000", "1234567890123456789"])("refuses %j", (typed) => {
    expect(readTypedMoney(typed)).toBeNull();
  });
});

describe("a pasted amount", () => {
  it.each([
    ["Rp2.200.000", "2200000"],
    ["Rp 2.200.000,00", "2200000.00"],
    ["Rp\u00a02.200.000,50 ", "2200000.50"],
    ["rp. 2.200.000,-", "2200000"],
    ["IDR 2,200,000.50", "2200000.50"],
    ["2200000", "2200000"],
    ["1500.5", "1500.5"],
    ["1.500", "1500"],
    ["1,500", "1500"],
    ["2 200 000", "2200000"],
    ["007", "7"],
    ["0", "0"],
  ])("reads %j as %j", (pasted, value) => {
    expect(readPastedMoney(pasted)).toBe(value);
  });

  it.each(["", "2,2 juta", "2jt", "-500", "(500)", "1.50.000", "1.500.00", "2.200,000", "1e6", "USD 500", "Rp", "1234567890123456789"])("does not guess what %j means", (pasted) => {
    expect(readPastedMoney(pasted)).toBeNull();
  });
});

it("shows a saved amount", () => {
  expect(["", "0", "999", "1000", "2200000.5"].map(formatMoneyInput)).toEqual(["", "0", "999", "1.000", "2.200.000,5"]);
});

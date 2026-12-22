import { describe, expect, it } from "vitest";
import { calculateTradeFigure, checkGrossAmount } from "./index.js";

const FUND = { quantity: 4, unitPrice: 4 };
const FULL = { quantity: 6, unitPrice: 8 };

describe("calculateTradeFigure", () => {
  it("works out each figure from the other two", () => {
    expect(
      calculateTradeFigure("quantity", { quantity: "", unitPrice: "1523.4567", grossAmount: "200000" }, FUND),
    ).toBe("131.2804");
    expect(
      calculateTradeFigure("unitPrice", { quantity: "131.2804", unitPrice: "", grossAmount: "200000" }, FUND),
    ).toBe("1523.4567");
    expect(
      calculateTradeFigure("grossAmount", { quantity: "131.2804", unitPrice: "1523.4567", grossAmount: "" }, FUND),
    ).toBe("200000");
    expect(
      calculateTradeFigure("quantity", { quantity: "", unitPrice: "9750", grossAmount: "4875000" }, FULL),
    ).toBe("500");
  });

  it("stays exact for amounts that a floating point number cannot hold", () => {
    expect(
      calculateTradeFigure("grossAmount", { quantity: "9007199254.740993", unitPrice: "1000", grossAmount: "" }, FULL),
    ).toBe("9007199254740.99");
  });

  it("gives no answer when there is none", () => {
    expect(calculateTradeFigure("quantity", { quantity: "", unitPrice: "0", grossAmount: "1000" }, FULL)).toBeNull();
    expect(calculateTradeFigure("unitPrice", { quantity: "0", unitPrice: "", grossAmount: "1000" }, FULL)).toBeNull();
    expect(calculateTradeFigure("quantity", { quantity: "", unitPrice: "900000000", grossAmount: "0.01" }, FULL)).toBeNull();
    expect(calculateTradeFigure("grossAmount", { quantity: "1", unitPrice: "0", grossAmount: "" }, FULL)).toBeNull();
  });

  it("always gives figures that the ledger accepts", () => {
    for (const unitPrice of ["1523.4567", "1000", "0.3333", "98765.4321", "7", "1.0001"]) {
      for (const grossAmount of ["200000", "100000.5", "33333.33", "1000000"]) {
        for (const digits of [FUND, FULL]) {
          const quantity = calculateTradeFigure("quantity", { quantity: "", unitPrice, grossAmount }, digits)!;
          expect(checkGrossAmount({ quantity, unitPrice, grossAmount }), `${grossAmount} / ${unitPrice}`).toMatchObject({ matches: true });
          const price = calculateTradeFigure("unitPrice", { quantity, unitPrice: "", grossAmount }, digits)!;
          expect(checkGrossAmount({ quantity, unitPrice: price, grossAmount }), `${grossAmount} / ${quantity}`).toMatchObject({ matches: true });
        }
      }
    }
  });
});

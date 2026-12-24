import { describe, expect, it } from "vitest";
import { valueAxis } from "./value-axis";

const ticksOf = ([low, high]: [number, number]) => Array.from({ length: 5 }, (_, index) => low + ((high - low) * index) / 4);

describe("valueAxis", () => {
  it("does not blow up a difference of one cent", () => {
    const { domain, format } = valueAxis([250_000, 250_000, 249_999.99]);
    expect(domain![1] - domain![0]).toBeCloseTo(1250);
    expect((domain![0] + domain![1]) / 2).toBeCloseTo(249_999.995);
    expect(new Set(ticksOf(domain!).map(format)).size).toBe(5);
  });

  it("leaves a real difference to the chart", () => {
    expect(valueAxis([250_000, 251_300]).domain).toBeUndefined();
    expect(valueAxis([250_000, 251_200]).domain).toBeDefined();
    expect(valueAxis([-100, 100]).domain).toBeUndefined();
  });

  it.each([
    [[5_000_000, 5_026_000], "5,007 jt", 5_006_500],
    [[1_000_000, 3_000_000], "1,5 jt", 1_500_000],
    [[200_000, 300_000], "225 rb", 225_000],
    [[1_500, 1_530], "1.507,5", 1_507.5],
    [[-20_000, 20_000], "-10 rb", -10_000],
  ])("labels the ticks of %j apart: %s", (values, label, tick) => {
    expect(valueAxis(values).format(tick).replace(/\s/g, " ").replace("−", "-")).toBe(label);
  });

  it("works without anything to measure", () => {
    expect(valueAxis([0, 0]).domain).toBeUndefined();
    expect(valueAxis([0, 0]).format(0)).toBe("0");
    expect(valueAxis([]).domain).toBeUndefined();
    expect(valueAxis([]).format(12.5)).toBe("12,5");
  });
});

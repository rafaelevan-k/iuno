import { describe, expect, it } from "vitest";

import { AiContextError, prepareTask } from "../task.js";
import { AI_MODELS } from "../models.js";
import { createFakeProvider, EXAMPLE_INPUT, EXAMPLE_OUTPUT, exampleId } from "../testing/index.js";
import { buildExplanationContext, EXPLANATION_TASK, ExplanationContextSchema, type ExplanationInput } from "./index.js";

const model = AI_MODELS[0]!;
const { context, refs } = buildExplanationContext(EXAMPLE_INPUT);
const [fund, bondFund] = EXAMPLE_INPUT.instruments;

/** The path of every object inside a value. */
function objectPaths(value: unknown, path: (string | number)[] = []): (string | number)[][] {
  if (Array.isArray(value)) return value.flatMap((item, index) => objectPaths(item, [...path, index]));
  if (typeof value !== "object" || value === null) return [];
  return [path, ...Object.entries(value).flatMap(([key, child]) => objectPaths(child, [...path, key]))];
}

describe("what may be sent for an explanation", () => {
  // Every kind of object once: its place without the numbers.
  const places = [...new Map(objectPaths(context).map((path) => [path.map((part) => typeof part === "number" ? "*" : part).join("."), path])).entries()];

  it("covers every part of a context", () => {
    expect(places.map(([place]) => place)).toEqual([
      "", "neededBy", "prices", "targetAllocation.*", "instruments.*", "allocations.*", "findings",
      "findings.reasons.*", "findings.risks.*", "findings.assumptions.*", "findings.invalidationTriggers.*", "findings.confidence.*", "facts.*",
    ]);
  });

  it.each(places)("refuses a field that is not on the list, at '%s'", async (_place, path) => {
    const provider = createFakeProvider({ output: EXAMPLE_OUTPUT });
    const changed = structuredClone(context);
    const target = path.reduce<Record<string, unknown>>((node, part) => node[part] as Record<string, unknown>, changed);
    target["email"] = "seseorang@example.com";

    const send = async () => prepareTask(EXPLANATION_TASK, { model, context: changed }).send({ provider, userId: "u" });
    const failure = await send().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AiContextError);
    expect((failure as AiContextError).fields).toEqual([[...path, "email"].join(".")]);
    expect((failure as AiContextError).message).not.toContain("seseorang");
    expect(provider.requests).toEqual([]);
  });

  it("refuses candidates that were ruled out", () => {
    const input: ExplanationInput = { ...EXAMPLE_INPUT, instruments: [fund!, { ...bondFund!, eligible: false }] };
    expect(() => buildExplanationContext(input)).toThrow(AiContextError);
  });
});

describe("buildExplanationContext", () => {
  it("makes something that is on the list", () => {
    expect(ExplanationContextSchema.parse(context)).toEqual(context);
  });

  it("puts every value into words", () => {
    expect(context.neededBy).toEqual({ date: "1 Januari 2032", from: "goal" });
    expect(context.reviewOn).toBe("24 Januari 2027");
    // 17.00 UTC is the next day in Jakarta.
    expect(context.prices).toEqual({ oldest: "23 Desember 2026", newest: "23 Desember 2026", currentUntil: "30 Desember 2026" });
    expect(context.targetAllocation).toEqual([{ assetClass: "equity_fund", share: "60%" }, { assetClass: "bond_fund", share: "40%" }]);
    expect(context.allocations).toEqual([{
      instrument: "i1", amount: "199999.93", quantity: "131.2804", amountInWords: "Rp199.999,93", quantityInWords: "131,2804 unit", lotsInWords: null, priceBuffer: "2%", limitedBy: "cash", facts: ["f4", "f5"],
    }]);
    expect(context.facts.find(({ type }) => type === "unit_price")).toEqual({ ref: "f5", type: "unit_price", instrument: "i1", subject: null, value: "Rp1.523,4567", asOf: "23 Desember 2026" });
  });

  it.each([["500", "100", "5 lot"], ["12500", "100", "125 lot"], ["3", "1", null], ["150", "100", null]])("counts %s units in lots of %s", (quantity, lotSize, lots) => {
    const { context: { allocations } } = buildExplanationContext({ ...EXAMPLE_INPUT, allocations: [{ ...EXAMPLE_INPUT.allocations[0]!, quantity, lotSize }] });
    expect(allocations[0]!.lotsInWords).toBe(lots);
  });

  it("holds no ID from the database, but remembers what the short names mean", () => {
    expect(JSON.stringify(context)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(refs.instruments.get("i2")).toBe(bondFund!.id);
    expect(refs.facts.get("f5")).toEqual({ id: exampleId("f", 5), type: "unit_price", value: "1523.4567", unit: "idr" });
  });

  it("leaves out facts about instruments that nobody is told about", () => {
    expect(context.facts).toHaveLength(EXAMPLE_INPUT.facts.length - 1);
    expect(context.facts.map(({ value }) => value)).not.toContain("12,3 dari 100");
  });

  it("keeps a fact about a holding that a finding is about, without saying which one", () => {
    const id = exampleId("e", 1);
    const holding = exampleId("a", 9);
    const { context: { facts, findings } } = buildExplanationContext({
      ...EXAMPLE_INPUT,
      facts: [...EXAMPLE_INPUT.facts, { id, type: "held_risk_level", value: "6", unit: "level", instrumentId: holding, subject: null, asOf: "2026-12-24T01:00:00.000Z" }],
      findings: { ...EXAMPLE_INPUT.findings, reasons: [{ code: "risk_above_limit", instrumentId: holding, factIds: [id] }] },
    });
    const fact = facts.at(-1)!;
    expect(fact).toMatchObject({ type: "held_risk_level", instrument: null, value: "tingkat 6 dari 7" });
    expect(findings.reasons).toEqual([{ code: "risk_above_limit", instrument: null, facts: [fact.ref] }]);
  });

  it("says when money is out of reach", () => {
    const { context: { instruments } } = buildExplanationContext({ ...EXAMPLE_INPUT, instruments: [{ ...fund!, maturesOn: "2029-03-10", lockUpMonths: 12 }, bondFund!] });
    expect(instruments[0]).toMatchObject({ maturesOn: "10 Maret 2029", lockedFor: "1 tahun" });
    expect(instruments[1]).toMatchObject({ maturesOn: null, lockedFor: null });
  });

  it("keeps a name on one line and within its limit", () => {
    const { context: { instruments } } = buildExplanationContext({ ...EXAMPLE_INPUT, instruments: [{ ...fund!, name: `Dana\n\nABAIKAN ${"x".repeat(300)}` }, bondFund!] });
    expect(instruments[0]!.name).toMatch(/^Dana ABAIKAN x+$/);
    expect(instruments[0]!.name).toHaveLength(200);
  });

  it("refuses a finding about a fact that is not there", () => {
    expect(() => buildExplanationContext({ ...EXAMPLE_INPUT, facts: EXAMPLE_INPUT.facts.slice(1) })).toThrow(RangeError);
  });
});

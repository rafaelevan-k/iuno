import {
  AssetClassSchema, CandidateKindSchema, ConfidenceLevelSchema, PurchaseLimitSchema, RecommendationActionSchema, RecommendationFactTypeSchema, ScoreComponentSchema,
  type AssetClass, type CandidateKind, type ConfidenceLevel, type PurchaseLimit, type RecommendationAction, type RecommendationFact, type ScoreComponent,
} from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { z } from "zod";

import { describeValue } from "../describe.js";
import { AiContextError } from "../task.js";
import { ASSUMPTIONS, codesOf, CONFIDENCE_REASONS, REASONS, RISKS, TRIGGERS } from "./findings.js";
import { FactRefSchema, InstrumentRefSchema } from "./output.js";

/** Values as they are written in a sentence. */
const words = z.string().min(1).max(200);
const findings = <Codes extends [string, ...string[]]>(codes: Codes) => z.array(z.strictObject({
  code: z.enum(codes),
  instrument: InstrumentRefSchema.nullable(),
  facts: z.array(FactRefSchema),
}));

/**
 * Everything that may leave Iuno for an explanation. Whatever is not named here
 * cannot be sent, at any depth. Not named on purpose: who the user is, what
 * their goals are called, single transactions, the journal, IDs from the
 * database, and candidates that were ruled out.
 */
export const ExplanationContextSchema = z.strictObject({
  action: RecommendationActionSchema,
  confidence: ConfidenceLevelSchema,
  neededBy: z.strictObject({ date: words, from: z.enum(["goal", "request", "questionnaire"]) }),
  reviewOn: words,
  /** Null when no price was used. */
  prices: z.strictObject({ oldest: words, newest: words, currentUntil: words.nullable() }).nullable(),
  targetAllocation: z.array(z.strictObject({ assetClass: AssetClassSchema, share: words })),
  instruments: z.array(z.strictObject({
    ref: InstrumentRefSchema,
    name: words,
    symbol: words.nullable(),
    assetClass: AssetClassSchema,
    kind: CandidateKindSchema,
    role: z.enum(["purchase", "saving_target", "watched", "alternative"]),
    /** What speaks for it most. */
    strengths: z.array(ScoreComponentSchema),
    maturesOn: words.nullable(),
    lockedFor: words.nullable(),
  })),
  allocations: z.array(z.strictObject({
    instrument: InstrumentRefSchema,
    /** To be repeated as they are. */
    amount: z.string(),
    quantity: z.string(),
    amountInWords: words,
    quantityInWords: words,
    /** Shares are ordered in lots; null for what is not. */
    lotsInWords: words.nullable(),
    /** How much the price may rise before the plan no longer fits. */
    priceBuffer: words.nullable(),
    limitedBy: PurchaseLimitSchema,
    facts: z.array(FactRefSchema).min(1),
  })).max(3),
  findings: z.strictObject({
    reasons: findings(codesOf(REASONS)),
    risks: findings(codesOf(RISKS)),
    assumptions: findings(codesOf(ASSUMPTIONS)),
    invalidationTriggers: findings(codesOf(TRIGGERS)),
    confidence: findings(codesOf(CONFIDENCE_REASONS)),
  }),
  facts: z.array(z.strictObject({
    ref: FactRefSchema,
    type: RecommendationFactTypeSchema,
    /** Null for the user, and for a holding that is not one of the instruments above. */
    instrument: InstrumentRefSchema.nullable(),
    /** The asset class or the issuer that it is about. */
    subject: words.nullable(),
    value: words,
    asOf: words,
  })).min(1),
});
export type ExplanationContext = z.infer<typeof ExplanationContextSchema>;

export type InstrumentRole = ExplanationContext["instruments"][number]["role"];
type FindingInput<Code extends string> = Readonly<{ code: Code; instrumentId?: string | null; factIds: readonly string[] }>;

/** A decision that was made, in the words of the rest of Iuno. Days are "2026-12-24". */
export type ExplanationInput = Readonly<{
  action: RecommendationAction;
  confidence: ConfidenceLevel;
  neededBy: Readonly<{ day: string; from: ExplanationContext["neededBy"]["from"] }>;
  reviewOn: string;
  prices: Readonly<{ oldest: Date; newest: Date; currentUntil: Date | null }> | null;
  targetAllocation: Partial<Readonly<Record<AssetClass, string>>>;
  instruments: readonly Readonly<{
    id: string;
    name: string;
    symbol: string | null;
    assetClass: AssetClass;
    kind: CandidateKind;
    role: InstrumentRole;
    /** False when it was ruled out. One that only takes more money than there is was not. */
    eligible: boolean;
    strengths: readonly ScoreComponent[];
    maturesOn: string | null;
    lockUpMonths: number;
  }>[];
  allocations: readonly Readonly<{ instrumentId: string; amount: string; quantity: string; lotSize: string; priceBufferPercent: number; limitedBy: PurchaseLimit; factIds: readonly string[] }>[];
  findings: Readonly<{
    reasons: readonly FindingInput<keyof typeof REASONS>[];
    risks: readonly FindingInput<keyof typeof RISKS>[];
    assumptions: readonly FindingInput<keyof typeof ASSUMPTIONS>[];
    invalidationTriggers: readonly FindingInput<keyof typeof TRIGGERS>[];
    confidence: readonly FindingInput<keyof typeof CONFIDENCE_REASONS>[];
  }>;
  facts: readonly Pick<RecommendationFact, "id" | "type" | "value" | "unit" | "instrumentId" | "subject" | "asOf">[];
}>;

/** What the short names in a context stand for. */
export type ExplanationRefs = Readonly<{
  /** The ID of the fact, and its value before it was put into words. */
  facts: ReadonlyMap<string, Pick<RecommendationFact, "id" | "type" | "value" | "unit">>;
  instruments: ReadonlyMap<string, string>;
}>;

const QUANTITY_FRACTION_DIGITS = 6;
const dayInJakarta = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" });
const describeMoment = (moment: Date) => describeValue(dayInJakarta.format(moment), "date");
/** One line, and not longer than the list allows: names come from outside. */
const tidy = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 200);

function countLots(quantity: string, lotSize: string): string | null {
  const [units, lot] = [parseDecimal(quantity, QUANTITY_FRACTION_DIGITS), parseDecimal(lotSize, QUANTITY_FRACTION_DIGITS)];
  // A "lot" of one unit or less is only how finely something can be bought.
  return lot <= 10n ** BigInt(QUANTITY_FRACTION_DIGITS) || units % lot !== 0n ? null : describeValue(String(units / lot), "lots");
}

/**
 * Picks what may be sent out of a decision, and gives everything in it a short
 * name. Facts about instruments that nobody is told about stay behind.
 */
export function buildExplanationContext(input: ExplanationInput): Readonly<{ context: ExplanationContext; refs: ExplanationRefs }> {
  const ruledOut = input.instruments.flatMap(({ eligible }, index) => eligible ? [] : [`instruments.${index}`]);
  if (ruledOut.length > 0) throw new AiContextError(ruledOut);

  const instrumentRefs = new Map(input.instruments.map(({ id }, index) => [id, `i${index + 1}`]));
  const all = Object.values(input.findings).flat() as readonly FindingInput<string>[];
  const used = new Set([...all, ...input.allocations].flatMap(({ factIds }) => factIds));
  const facts = input.facts.filter(({ id, instrumentId }) => used.has(id) || (instrumentId !== null && instrumentRefs.has(instrumentId)));
  const factRefs = new Map(facts.map(({ id }, index) => [id, `f${index + 1}`]));

  const refOf = (refs: ReadonlyMap<string, string>, id: string) => {
    const ref = refs.get(id);
    if (ref === undefined) throw new RangeError("A finding refers to something that is not there");
    return ref;
  };
  const refsOf = (ids: readonly string[]) => [...new Set(ids)].map((id) => refOf(factRefs, id));
  const toFindings = <Code extends string>(given: readonly FindingInput<Code>[]) => given.map(({ code, instrumentId = null, factIds }) =>
    // A holding is not one of the instruments; its facts say what there is to know.
    ({ code, instrument: instrumentId === null ? null : instrumentRefs.get(instrumentId) ?? null, facts: refsOf(factIds) }));

  const context: ExplanationContext = {
    action: input.action,
    confidence: input.confidence,
    neededBy: { date: describeValue(input.neededBy.day, "date"), from: input.neededBy.from },
    reviewOn: describeValue(input.reviewOn, "date"),
    prices: input.prices && {
      oldest: describeMoment(input.prices.oldest),
      newest: describeMoment(input.prices.newest),
      currentUntil: input.prices.currentUntil && describeMoment(input.prices.currentUntil),
    },
    targetAllocation: (Object.entries(input.targetAllocation) as [AssetClass, string][])
      .filter(([, share]) => Number(share) > 0)
      .map(([assetClass, share]) => ({ assetClass, share: describeValue(share, "percent") })),
    instruments: input.instruments.map(({ id, name, symbol, assetClass, kind, role, strengths, maturesOn, lockUpMonths }) => ({
      ref: refOf(instrumentRefs, id), name: tidy(name), symbol: symbol === null ? null : tidy(symbol), assetClass, kind, role, strengths: [...strengths],
      maturesOn: maturesOn === null ? null : describeValue(maturesOn, "date"),
      lockedFor: lockUpMonths === 0 ? null : describeValue(String(lockUpMonths), "months"),
    })),
    allocations: input.allocations.map(({ instrumentId, amount, quantity, lotSize, priceBufferPercent, limitedBy, factIds }) => ({
      instrument: refOf(instrumentRefs, instrumentId), amount, quantity,
      amountInWords: describeValue(amount, "idr"),
      quantityInWords: describeValue(quantity, "units"),
      lotsInWords: countLots(quantity, lotSize),
      priceBuffer: priceBufferPercent === 0 ? null : describeValue(String(priceBufferPercent), "percent"),
      limitedBy, facts: refsOf(factIds),
    })),
    findings: {
      reasons: toFindings(input.findings.reasons),
      risks: toFindings(input.findings.risks),
      assumptions: toFindings(input.findings.assumptions),
      invalidationTriggers: toFindings(input.findings.invalidationTriggers),
      confidence: toFindings(input.findings.confidence),
    },
    facts: facts.map(({ id, type, value, unit, instrumentId, subject, asOf }) => ({
      ref: refOf(factRefs, id), type,
      instrument: instrumentId === null ? null : instrumentRefs.get(instrumentId) ?? null,
      subject: subject === null ? null : tidy(subject),
      value: describeValue(value, unit),
      asOf: describeMoment(new Date(asOf)),
    })),
  };
  return {
    context,
    refs: {
      facts: new Map(facts.map(({ id, type, value, unit }) => [refOf(factRefs, id), { id, type, value, unit }])),
      instruments: new Map([...instrumentRefs].map(([id, ref]) => [ref, id])),
    },
  };
}

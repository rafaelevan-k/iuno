import { ConfidenceLevelSchema, RecommendationActionSchema } from "@iuno/contracts";
import { z } from "zod";

import { ASSUMPTIONS, codesOf, CONFIDENCE_REASONS, REASONS, RISKS, TRIGGERS } from "./findings.js";

/** Short names for facts and instruments. A model copies "f12" without a mistake, and an ID tells the provider nothing it needs. */
export const FactRefSchema = z.string().regex(/^f[1-9]\d{0,2}$/);
export const InstrumentRefSchema = z.string().regex(/^i[1-9]\d{0,1}$/);

/** As long as a stored statement can be. */
const TextSchema = z.string().trim().min(1).max(600);
const factRefs = z.array(FactRefSchema).max(12);
/** Whatever speaks for or against a decision needs proof. */
const proof = factRefs.min(1);

const statements = <Code extends [string, ...string[]], Facts extends z.ZodType>(codes: Code, facts: Facts) => z.array(z.strictObject({ code: z.enum(codes), text: TextSchema, facts }));

/**
 * What a model has to answer. The date of the data and the disclaimer are not in
 * here: Iuno knows them, so there is nothing for a model to add.
 */
export const ExplanationOutputSchema = z.strictObject({
  action: RecommendationActionSchema,
  /** Repeats the plan, so that an answer about something else is noticed. */
  allocations: z.array(z.strictObject({ instrument: InstrumentRefSchema, amount: z.string(), quantity: z.string(), facts: proof })).max(3),
  summary: z.strictObject({ text: TextSchema, facts: factRefs }),
  reasons: statements(codesOf(REASONS), proof).min(1).max(12),
  risks: statements(codesOf(RISKS), proof).min(1).max(12),
  assumptions: statements(codesOf(ASSUMPTIONS), factRefs).max(6),
  alternatives: z.array(z.strictObject({ instrument: InstrumentRefSchema, text: TextSchema, facts: proof })).max(3),
  invalidationTriggers: statements(codesOf(TRIGGERS), factRefs).min(1).max(8),
  confidence: z.strictObject({ level: ConfidenceLevelSchema, reasons: statements(codesOf(CONFIDENCE_REASONS), factRefs).min(1).max(7) }),
});
export type ExplanationOutput = z.infer<typeof ExplanationOutputSchema>;

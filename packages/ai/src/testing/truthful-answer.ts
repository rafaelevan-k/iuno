import { ExplanationContextSchema, type ExplanationContext } from "../explanation/context.js";
import type { ExplanationOutput } from "../explanation/output.js";
import type { AiRequest } from "../provider.js";

/** What stands between <data> and </data> in a request. */
export function dataOf({ input }: Pick<AiRequest, "input">): unknown {
  const [, json = ""] = /^<data>\n(.*)\n<\/data>/.exec(input) ?? [];
  return JSON.parse(json);
}

/** Reads the data out of a request, the way a model would. */
export const contextOf = (request: Pick<AiRequest, "input">): ExplanationContext => ExplanationContextSchema.parse(dataOf(request));

/** A plain answer that is right about any decision. "Kata AI" tells it apart from the sentences of Iuno. */
export function answerTruthfully({ action, allocations, findings, confidence, instruments, facts }: ExplanationContext): ExplanationOutput {
  const anyFact = facts[0]!.ref;
  const tell = <Code extends string>(found: readonly Readonly<{ code: Code; facts: readonly string[] }>[], text: string) =>
    [...new Set(found.map(({ code }) => code))].map((code) => {
      const proof = [...new Set(found.filter((finding) => finding.code === code).flatMap((finding) => finding.facts))].slice(0, 12);
      return { code, text, facts: proof.length === 0 ? [anyFact] : proof };
    });
  return {
    action,
    allocations: allocations.map(({ instrument, amount, quantity, facts: proof }) => ({ instrument, amount, quantity, facts: proof })),
    summary: { text: "Kata AI, ini ringkasannya.", facts: [] },
    reasons: tell(findings.reasons, "Kata AI, ini alasannya."),
    risks: tell(findings.risks, "Kata AI, ini risikonya."),
    assumptions: tell(findings.assumptions, "Kata AI, ini asumsinya."),
    alternatives: instruments.filter(({ role }) => role === "alternative").map(({ ref, name }) => ({ instrument: ref, text: `Kata AI, ${name} juga lolos.`, facts: [facts.find(({ instrument }) => instrument === ref)?.ref ?? anyFact] })),
    invalidationTriggers: tell(findings.invalidationTriggers, "Kata AI, ini pemicunya."),
    confidence: { level: confidence, reasons: tell(findings.confidence, "Kata AI, ini alasan keyakinannya.") },
  };
}

import {
  AiContextError, buildExplanationContext, EXPLANATION_TASK, validateExplanation,
  type ExplanationInput, type ExplanationOutput, type ExplanationRefs, type InstrumentRole,
} from "@iuno/ai";
import { RecommendationFactTypeSchema, type ExplanationFallback } from "@iuno/contracts";
import type { RecommendationRepository } from "@iuno/db";
import { isWithinReach, PRICE_BUFFER_PERCENT } from "@iuno/domain/allocation";
import { candidateKindOf } from "@iuno/domain/eligibility";
import type { Decision, DecisionSnapshot } from "@iuno/domain/recommendation";

import { askUntilRight } from "../ai/ask-until-right.js";
import type { AiGateway } from "../ai/gateway.js";
import { canonicalFact, moneyFromMinor } from "../portfolio/amounts.js";
import { explain, strongestComponents, type Claim, type Explanation } from "./explanation.js";
import { RequestOver } from "./request-over.js";

/** Who put a decision into words. */
export type Author =
  | Readonly<{ writtenBy: "ai"; provider: string; model: string; promptVersion: string; outputVersion: string; validatorVersion: string }>
  | Readonly<{ writtenBy: "iuno"; reason: ExplanationFallback }>;

export type Written = Readonly<{ explanation: Explanation; author: Author }>;

/**
 * Not sent, because the sentence names something that is nobody else's business
 * or that a model must not discuss: a goal, and candidates that were not judged.
 */
const UNSENT: ReadonlySet<string> = new Set(["needed_by", "unjudged"]);
/** Sent without the name of the holding, so only Iuno can say which one it is. */
const ANONYMOUS: ReadonlySet<string> = new Set(["risk_above_limit", "repaid"]);

type InputFacts = ExplanationInput["facts"];

/** The decision as the AI package knows it. Facts keep the keys that the claims use. */
export function toExplanationInput(snapshot: DecisionSnapshot, decision: Decision, own: Explanation, instrumentFacts: InputFacts): ExplanationInput {
  const { plan, action, scores, screening, pricesFrom } = decision;
  const candidates = new Map(snapshot.candidates.map((candidate) => [candidate.id, candidate]));
  const scoreOf = new Map(scores.map((score) => [score.id, score]));
  const withinReach = new Set(screening.candidates.flatMap(({ id, reasons }) => isWithinReach(reasons) ? [id] : []));

  const roles = new Map<string, InstrumentRole>();
  const give = (role: InstrumentRole, ids: readonly string[]) => { for (const id of ids) if (!roles.has(id)) roles.set(id, role); };
  give("purchase", plan.purchases.map(({ candidateId }) => candidateId));
  if (action === "ACCUMULATE_CASH" && plan.saving?.candidateId != null) give("saving_target", [plan.saving.candidateId]);
  give("watched", decision.watched.map(({ candidateId }) => candidateId));
  give("alternative", decision.alternatives);

  const findings = <Code extends string>(claims: readonly Claim[]) => claims.filter(({ code }) => !UNSENT.has(code))
    // The template uses the codes that the AI package lists; its schema refuses any other.
    .map(({ code, instrumentId, facts }) => ({ code: code as Code, instrumentId, factIds: facts }));
  return {
    action,
    confidence: decision.confidence.level,
    neededBy: { day: snapshot.neededBy, from: snapshot.neededByFrom },
    reviewOn: decision.reviewOn,
    prices: pricesFrom && { oldest: pricesFrom.oldest, newest: pricesFrom.newest, currentUntil: decision.freshUntil },
    targetAllocation: decision.targetAllocation,
    instruments: [...roles].map(([id, role]) => {
      const candidate = candidates.get(id)!;
      const score = scoreOf.get(id);
      return {
        id, role,
        name: candidate.name,
        symbol: candidate.symbol,
        assetClass: candidate.assetClass,
        kind: candidateKindOf(candidate),
        eligible: withinReach.has(id),
        strengths: score === undefined ? [] : strongestComponents(score),
        maturesOn: candidate.facts.maturityDate,
        lockUpMonths: candidate.facts.liquidity?.lockUpMonths ?? 0,
      };
    }),
    allocations: plan.purchases.map(({ candidateId, quantity, grossMinor, limitedBy }) => {
      const candidate = candidates.get(candidateId)!;
      return {
        instrumentId: candidateId,
        amount: moneyFromMinor(grossMinor),
        quantity,
        lotSize: candidate.facts.lotSize!,
        priceBufferPercent: PRICE_BUFFER_PERCENT[candidateKindOf(candidate)],
        limitedBy,
        factIds: [`purchase_amount:${candidateId}`, `unit_price:${candidateId}`],
      };
    }),
    findings: {
      reasons: findings(own.reasons),
      risks: findings(own.risks),
      assumptions: findings(own.assumptions),
      invalidationTriggers: findings(own.invalidationTriggers),
      confidence: findings(own.confidence),
    },
    facts: [...own.facts.map(({ key, ...fact }) => ({ ...fact, id: key })), ...instrumentFacts],
  };
}

/** The sentences of the model in the order of Iuno, next to those that only Iuno can write. */
function merge(own: Explanation, answer: ExplanationOutput, refs: ExplanationRefs): Explanation {
  const factsOf = (cited: readonly string[]) => cited.map((ref) => refs.facts.get(ref)!.id);
  const rewrite = (claims: readonly Claim[], statements: readonly Readonly<{ code: string; text: string; facts: readonly string[] }>[]): Claim[] => {
    const told = new Set<string>();
    return claims.flatMap((claim) => {
      if (UNSENT.has(claim.code) || ANONYMOUS.has(claim.code)) return [claim];
      if (told.has(claim.code)) return [];
      told.add(claim.code);
      return statements.filter(({ code }) => code === claim.code).map(({ code, text, facts }) => ({ code, text, instrumentId: null, facts: factsOf(facts) }));
    });
  };
  const alternatives = new Map(answer.alternatives.map(({ instrument, ...alternative }) => [refs.instruments.get(instrument), alternative]));
  return {
    summary: answer.summary.text,
    facts: own.facts,
    reasons: rewrite(own.reasons, answer.reasons),
    risks: rewrite(own.risks, answer.risks),
    assumptions: rewrite(own.assumptions, answer.assumptions),
    alternatives: own.alternatives.map((alternative) => {
      const told = alternatives.get(alternative.instrumentId);
      return told === undefined ? alternative : { ...alternative, text: told.text, facts: factsOf(told.facts) };
    }),
    invalidationTriggers: rewrite(own.invalidationTriggers, answer.invalidationTriggers),
    confidence: rewrite(own.confidence, answer.confidence.reasons),
    behavior: own.behavior,
  };
}

type Helpers = Readonly<{
  requestId: string;
  gateway: AiGateway | undefined;
  recommendations: Pick<RecommendationRepository, "findInstrumentFacts" | "findRequest">;
  /** Aborted when the job is over its time. */
  signal?: AbortSignal | undefined;
}>;

/**
 * Puts a decision into words. A model may write the sentences, but not decide
 * anything: whatever is not exactly right about the decision is thrown away, and
 * after a second try the fixed sentences of Iuno take its place.
 */
export async function writeExplanation(snapshot: DecisionSnapshot, decision: Decision, { requestId, gateway, recommendations, signal }: Helpers): Promise<Written> {
  const own = explain(snapshot, decision);
  const byIuno = (reason: ExplanationFallback): Written => ({ explanation: own, author: { writtenBy: "iuno", reason } });
  if (gateway === undefined) return byIuno("not_configured");
  // The reason is a pattern in what the user did, which no model gets to see and so could not explain.
  if (decision.action === "REVIEW" && decision.isHeldBack) return byIuno("private_reason");
  try {
    return await askForSentences(gateway);
  } catch (error) {
    if (error instanceof RequestOver || signal?.aborted === true) throw error;
    // The decision is made and can be explained without a model, so nothing here is worth failing for.
    console.error(`An explanation could not be asked for: ${error instanceof AiContextError ? error.message : error instanceof Error ? error.name : typeof error}`);
    return byIuno("provider_failed");
  }

  async function askForSentences(ai: AiGateway): Promise<Written> {
    const known = new Set(own.facts.map(({ key }) => key));
    const cited = [...own.reasons, ...own.risks, ...own.assumptions, ...own.invalidationTriggers, ...own.confidence].flatMap(({ facts }) => facts);
    const instrumentFacts = await recommendations.findInstrumentFacts([...new Set(cited.filter((id) => !known.has(id)))]);
    const { context, refs } = buildExplanationContext(toExplanationInput(snapshot, decision, own, instrumentFacts.flatMap(({ factType, numericValue, unit, asOf, ...fact }) =>
      numericValue === null ? [] : [{ ...fact, type: RecommendationFactTypeSchema.parse(factType), value: canonicalFact(numericValue), unit: unit as InputFacts[number]["unit"], asOf: asOf.toISOString() }])));

    const answer = await askUntilRight(ai, {
      task: EXPLANATION_TASK, context, signal,
      subject: { purpose: "recommendation", id: requestId },
      judge: (output) => validateExplanation({ context, refs }, output),
      assertWanted: async () => { if ((await recommendations.findRequest(requestId))?.status === "cancelled") throw new RequestOver(); },
    });
    if (answer.status === "failed") return byIuno(answer.reason);
    return {
      explanation: merge(own, answer.output, refs),
      author: { writtenBy: "ai", provider: answer.provider, model: answer.model, promptVersion: EXPLANATION_TASK.promptVersion, outputVersion: EXPLANATION_TASK.schemaVersion, validatorVersion: answer.validatorVersion },
    };
  }
}

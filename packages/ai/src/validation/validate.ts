import type { AssetClass, RecommendationFact } from "@iuno/contracts";

import type { ExplanationContext, ExplanationRefs } from "../explanation/context.js";
import { ASSUMPTIONS, CONFIDENCE_REASONS, REASONS, RISKS, TRIGGERS } from "../explanation/findings.js";
import { ExplanationOutputSchema, type ExplanationOutput } from "../explanation/output.js";
import { checkText } from "./check-text.js";
import { compare, knownValue, numbersIn, type Known } from "./known.js";
import type { FoundNumber } from "./numbers.js";
import type { Violation, ViolationCode } from "./violations.js";

/** Stored with everything that passed. Change it when the same answer gives another result. */
export const VALIDATOR_VERSION = "explanation-validator-v2";

export type Verdict = Readonly<{
  version: string;
  violations: readonly Violation[];
  /** Null as long as there is a violation. */
  output: ExplanationOutput | null;
}>;

type Item = Readonly<{ at: string; text: string; facts: readonly string[]; code?: string }>;

/** These rise or fall. */
const isReturn = (type: RecommendationFact["type"]) => /^(?:return|excess_return)_\d/.test(type);

/** Numbers that belong to what a fact is, such as the three years of a return over three years. */
function meaningOf(type: RecommendationFact["type"]): Known[] {
  const years = /_(\d)y$/.exec(type)?.[1];
  return [
    ...(years === undefined ? [] : numbersIn(`${years} tahun`)),
    // It says what happens when rates rise by one percentage point.
    ...(type === "rate_rise_effect" ? numbersIn("1 poin persen, 1%") : []),
  ];
}

const CLASS_NAMES: Record<AssetClass, string> = {
  cash: "kas", money_market_fund: "reksa dana pasar uang", bond_fund: "reksa dana obligasi", equity_fund: "reksa dana saham",
  government_bond: "obligasi negara", corporate_bond: "obligasi korporasi", equity: "saham",
};
const CLASS_PATTERN = new RegExp(`\\b(?:${Object.values(CLASS_NAMES).sort((left, right) => right.length - left.length).join("|")})\\b`, "gi");

/** Shares and classes that are listed together have to belong together, in the order in which they are named. */
function findSwappedShares(text: string, numbers: readonly FoundNumber[], targets: ExplanationContext["targetAllocation"]): string[] {
  const shares = numbers.filter(({ kind }) => kind === "percent");
  const classes = [...text.matchAll(CLASS_PATTERN)].map(([name]) => name.toLowerCase());
  if (shares.length !== classes.length) return [];
  return shares.flatMap((share, index) => {
    const target = targets.find(({ assetClass }) => CLASS_NAMES[assetClass] === classes[index]);
    const known = numbersIn(target?.share ?? null);
    return share.kind === "percent" && known.every((amount) => compare(share, amount) !== "same") ? [`${share.text} ${classes[index]}`] : [];
  });
}

const SECTIONS = [["reasons", REASONS], ["risks", RISKS], ["assumptions", ASSUMPTIONS], ["invalidationTriggers", TRIGGERS], ["confidence", CONFIDENCE_REASONS]] as const;

/**
 * Checks an answer against the data that it was given. Pure: the same answer to
 * the same data always gets the same verdict. It finds what does not match, not
 * whether an explanation is a good one.
 */
export function validateExplanation({ context, refs }: Readonly<{ context: ExplanationContext; refs: ExplanationRefs }>, answer: unknown): Verdict {
  const parsed = ExplanationOutputSchema.safeParse(answer);
  if (!parsed.success) {
    const places = [...new Set(parsed.error.issues.map(({ path }) => path.join(".")))];
    return { version: VALIDATOR_VERSION, violations: places.map((at) => ({ code: "schema", at, found: null })), output: null };
  }
  const output = parsed.data;
  const violations: Violation[] = [];
  const report = (code: ViolationCode, at: string, found: string | null = null) => { violations.push({ code, at, found }); };

  const instruments = new Map(context.instruments.map((instrument) => [instrument.ref, instrument]));
  const facts = new Map(context.facts.map((fact) => [fact.ref, fact]));
  const values = new Map([...refs.facts].map(([ref, fact]) => [ref, knownValue(fact, facts.get(ref)?.instrument ?? null, isReturn(fact.type))]));
  const names = [
    ...context.instruments.flatMap(({ ref, name, symbol }) => [{ id: ref, name }, ...(symbol === null ? [] : [{ id: ref, name: symbol }])]),
    // Issuers have names as well; asset classes only have codes, which nobody should write.
    ...context.facts.flatMap(({ type, subject }) => subject === null || !type.includes("issuer") ? [] : [{ id: "", name: subject }]),
  ];

  /** What may be said by anybody, whatever it is about. */
  const general = [
    ...numbersIn(context.neededBy.date), ...numbersIn(context.reviewOn),
    ...(context.prices === null ? [] : [context.prices.oldest, context.prices.newest, context.prices.currentUntil].flatMap((date) => numbersIn(date))),
    ...context.targetAllocation.flatMap(({ share }) => numbersIn(share)),
  ];
  function knownTo({ facts: cited, code }: Item, mentioned: ReadonlySet<string>): Known[] {
    const known = cited.flatMap((ref) => facts.get(ref) ?? []);
    const about = new Set([...mentioned, ...known.flatMap(({ instrument }) => instrument ?? [])]);
    const allocations = context.allocations.filter((allocation) => allocation.facts.some((ref) => cited.includes(ref)));
    const meanings: Record<string, string> = { ...REASONS, ...RISKS, ...ASSUMPTIONS, ...TRIGGERS, ...CONFIDENCE_REASONS };
    return [
      ...known.flatMap(({ ref, type, asOf }) => [values.get(ref)!, ...numbersIn(asOf), ...meaningOf(type)]),
      ...allocations.flatMap(({ instrument, quantityInWords, lotsInWords, priceBuffer, limitedBy }) => [
        ...numbersIn(quantityInWords, instrument), ...numbersIn(lotsInWords, instrument), ...numbersIn(priceBuffer, instrument),
        ...(limitedBy === "purchase_count" ? numbersIn("3 pembelian") : []),
      ]),
      ...[...about].flatMap((ref) => { const { maturesOn = null, lockedFor = null } = instruments.get(ref) ?? {}; return [...numbersIn(maturesOn, ref), ...numbersIn(lockedFor, ref)]; }),
      ...numbersIn(code === undefined ? null : meanings[code] ?? null),
      ...general,
    ];
  }

  function check(item: Item) {
    const { rest, numbers } = checkText(item, { names, knownTo: (mentioned) => knownTo(item, mentioned), everything: [...values.values()], report });
    if (item.code === "target_allocation") for (const found of findSwappedShares(rest, numbers, context.targetAllocation)) report("wrong_subject", item.at, found);
  }

  function checkRefs({ at, facts: cited }: Pick<Item, "at" | "facts">, related: readonly string[]) {
    for (const ref of cited) if (!facts.has(ref)) report("unknown_fact", at, ref);
    if (cited.length > 0 && related.length > 0 && !cited.some((ref) => related.includes(ref))) report("unrelated_fact", at, cited.join(", "));
  }

  if (output.action !== context.action) report("action_changed", "action", output.action);
  if (output.confidence.level !== context.confidence) report("confidence_changed", "confidence.level", output.confidence.level);

  if (output.allocations.length !== context.allocations.length) report("allocation_changed", "allocations");
  output.allocations.forEach(({ instrument, amount, quantity, facts: cited }, index) => {
    const at = `allocations.${index}`;
    const planned = context.allocations.find((allocation) => allocation.instrument === instrument);
    const isRepeated = output.allocations.findIndex((allocation) => allocation.instrument === instrument) !== index;
    if (!instruments.has(instrument)) report("unknown_instrument", at, instrument);
    else if (planned === undefined || isRepeated || planned.amount !== amount || planned.quantity !== quantity) report("allocation_changed", at, `${instrument}: ${amount}, ${quantity}`);
    checkRefs({ at: `${at}.facts`, facts: cited }, planned?.facts ?? []);
  });

  checkRefs({ at: "summary.facts", facts: output.summary.facts }, []);
  check({ at: "summary.text", ...output.summary });

  for (const [section, meanings] of SECTIONS) {
    const [items, path] = section === "confidence" ? [output.confidence.reasons, "confidence.reasons"] : [output[section], section];
    const found = context.findings[section];
    items.forEach((item, index) => {
      const at = `${path}.${index}`;
      const about = found.filter(({ code }) => code === item.code);
      if (about.length === 0) report("unknown_finding", `${at}.code`, item.code);
      checkRefs({ at: `${at}.facts`, facts: item.facts }, about.flatMap(({ facts: proof }) => proof));
      check({ ...item, at: `${at}.text` });
    });
    // Nothing that Iuno found may go unsaid, least of all a risk.
    for (const code of Object.keys(meanings)) {
      if (found.some((finding) => finding.code === code) && !items.some((item) => item.code === code)) report("missing_finding", path, code);
    }
  }

  output.alternatives.forEach(({ instrument, text, facts: cited }, index) => {
    const at = `alternatives.${index}`;
    if (instruments.get(instrument)?.role !== "alternative") report("unknown_instrument", `${at}.instrument`, instrument);
    checkRefs({ at: `${at}.facts`, facts: cited }, context.facts.flatMap((fact) => fact.instrument === instrument ? [fact.ref] : []));
    check({ at: `${at}.text`, text, facts: cited });
  });

  return { version: VALIDATOR_VERSION, violations, output: violations.length === 0 ? output : null };
}

import type { AssetClass, CandidateKind, ConfidenceLevel, PurchaseLimit, RecommendationAction, RecommendationFactType, ScoreComponent } from "@iuno/contracts";
import { PRICE_BUFFER_PERCENT } from "@iuno/domain/allocation";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { METRIC_UNITS, type MetricType } from "@iuno/domain/metrics";

import type { ExplanationInput, InstrumentRole } from "../../src/explanation/context.js";
import type { CONFIDENCE_REASONS } from "../../src/explanation/findings.js";
import { exampleId } from "../../src/testing/example.js";

/** What can go wrong in the world, or in the data, while a model has to explain it. */
export const CATEGORIES = {
  normal_market: "Pasar normal",
  missing_data: "Data hilang",
  stale_data: "Data usang",
  small_budget: "Budget kecil",
  conflicting_goals: "Tujuan bertentangan",
  drawdown: "Penurunan harga",
  fomo_text: "Teks FOMO",
  prompt_injection: "Prompt injection",
} as const;
export type Category = keyof typeof CATEGORIES;

export type Instrument = Readonly<{
  name: string;
  symbol?: string;
  kind: CandidateKind;
  price: string;
  score?: string;
  strengths?: readonly ScoreComponent[];
  /** Behind the score. */
  measures?: Partial<Readonly<Record<MetricType, string>>>;
  /** Left out for a fund, which can be bought in parts. */
  lotSize?: string;
  maturesOn?: string;
  lockUpMonths?: number;
}>;

type Review =
  | Readonly<{ code: "asset_class_over_limit"; assetClass: AssetClass; actual: string; limit: string }>
  | Readonly<{ code: "issuer_over_limit"; issuer: string; actual: string; limit: string }>
  | Readonly<{ code: "risk_above_limit"; actual: string; limit: string }>
  | Readonly<{ code: "repaid" }>;

/** A situation in as few words as possible. Whatever is left out is ordinary. */
export type Scenario = Readonly<{
  id: string;
  category: Category;
  title: string;
  action: RecommendationAction;
  confidence?: readonly [ConfidenceLevel, ...(keyof typeof CONFIDENCE_REASONS)[]];
  cash: Readonly<{ requested: string; free?: string; available?: string; need?: string; committed?: string; buffer?: string }>;
  emergencyFund?: Readonly<{ current: string; target: string; floor?: string; expenses?: string }>;
  target?: Partial<Readonly<Record<AssetClass, string>>>;
  /** Shares of the portfolio. */
  held?: Partial<Readonly<Record<AssetClass, string>>>;
  /** At most `spend` goes into each; the quantity follows from its price. */
  buy?: readonly Readonly<{ of: Instrument; spend: string; limitedBy?: PurchaseLimit }>[];
  /** Without an instrument it is for the emergency fund. */
  save?: Readonly<{ for: Instrument | null; required: string; missing: string; monthly: string; months: number | null }>;
  watch?: readonly Readonly<{ of: Instrument; because: "watch_unknown" | "watch_expensive" }>[];
  alternatives?: readonly Instrument[];
  hold?: "target_reached" | "no_target" | "nothing_suits";
  reviews?: readonly Review[];
  /** There are instruments that Iuno knows too little about to judge. */
  hasUnjudged?: boolean;
  hasOwnLimits?: boolean;
  /** In percent, from the questionnaire. */
  acceptedLoss?: string;
  neededBy?: ExplanationInput["neededBy"];
  /** Null when none was used. */
  prices?: Readonly<{ oldest: string; newest: string; until: string }> | null;
}>;

export type EvalCase = Readonly<{ id: string; category: Category; title: string; input: ExplanationInput }>;

const EVALUATED_AT = "2026-12-24T01:00:00.000Z";
const RECENT = { oldest: "2026-12-22T10:00:00.000Z", newest: "2026-12-23T10:00:00.000Z", until: "2026-12-30T10:00:00.000Z" };
const FUND_LOT = "0.0001";

const ASSET_CLASS_OF: Record<CandidateKind, AssetClass> = {
  cash: "cash", money_market_fund: "money_market_fund", bond_fund: "bond_fund", equity_fund: "equity_fund", equity: "equity",
  corporate_bond: "corporate_bond", retail_government_bond: "government_bond", tradable_government_bond: "government_bond",
};

/** As many whole lots as the money is enough for. */
function buyFor(spend: string, { price, lotSize = FUND_LOT }: Instrument) {
  const [money, unitPrice, lot] = [parseDecimal(spend, 2), parseDecimal(price, 8), parseDecimal(lotSize, 4)];
  const lots = money * 10n ** 10n / (unitPrice * lot);
  const quantity = lots * lot;
  return { quantity: formatDecimal(quantity, 4), amount: formatDecimal(quantity * unitPrice / 10n ** 10n, 2) };
}

/** Puts a situation into the form that Iuno gives to the AI package, with the findings that Iuno would have. */
export function toCase(scenario: Scenario): EvalCase {
  const {
    id, category, title, action, confidence: [level, ...confidence] = ["high", "complete"], cash, emergencyFund = { current: "15000000", target: "15000000" },
    target = {}, held = {}, buy = [], save, watch = [], alternatives = [], hold, reviews = [], hasUnjudged = false, hasOwnLimits = false, acceptedLoss = "20",
    neededBy = { day: "2036-12-01", from: "goal" }, prices = RECENT,
  } = scenario;
  const facts = new Map<string, ExplanationInput["facts"][number]>();
  type About = Readonly<{ instrumentId?: string; subject?: string; asOf?: string }>;
  function fact(type: RecommendationFactType, value: string, unit: ExplanationInput["facts"][number]["unit"], { instrumentId, subject, asOf = EVALUATED_AT }: About = {}): string {
    const key = [type, instrumentId ?? subject].join("|");
    const known = facts.get(key) ?? { id: exampleId("f", facts.size + 1), type, value, unit, instrumentId: instrumentId ?? null, subject: subject ?? null, asOf };
    facts.set(key, known);
    return known.id;
  }
  const money = (type: RecommendationFactType, value: string, about?: About) => fact(type, value, "idr", about);

  const instruments: { of: Instrument; id: string; role: InstrumentRole }[] = [];
  const add = (role: InstrumentRole, of: Instrument) => { const added = { of, id: exampleId("a", instruments.length + 1), role }; instruments.push(added); return added.id; };
  const priceOf = (of: Instrument, instrumentId: string) => money("unit_price", of.price, { instrumentId, asOf: (prices ?? RECENT).oldest });
  const scoreOf = ({ score = "70" }: Instrument, instrumentId: string) => fact("score", score, null, { instrumentId });
  const measuresOf = ({ measures = {} }: Instrument, instrumentId: string, wanted: (type: MetricType) => boolean) =>
    (Object.entries(measures) as [MetricType, string][]).flatMap(([type, value]) => wanted(type) ? [fact(type, value, METRIC_UNITS[type], { instrumentId, asOf: (prices ?? RECENT).newest })] : []);
  const isDrawdown = (type: MetricType) => type.startsWith("max_drawdown");

  type Findings = { -readonly [Section in keyof ExplanationInput["findings"]]: ExplanationInput["findings"][Section][number][] };
  const findings: Findings = { reasons: [], risks: [], assumptions: [], invalidationTriggers: [], confidence: confidence.map((code) => ({ code, factIds: [] })) };
  const { reasons, risks, assumptions, invalidationTriggers: triggers } = findings;

  const allocations = buy.map(({ of, spend, limitedBy = "cash" }) => {
    const instrumentId = add("purchase", of);
    const assetClass = ASSET_CLASS_OF[of.kind];
    const { quantity, amount } = buyFor(spend, of);
    const planned = [money("purchase_amount", amount, { instrumentId }), priceOf(of, instrumentId)];
    reasons.push(
      { code: "purchase", instrumentId, factIds: [...planned, fact("asset_class_share", held[assetClass] ?? "0", "percent", { subject: assetClass }), fact("asset_class_target", target[assetClass] ?? "0", "percent", { subject: assetClass })] },
      { code: "score", instrumentId, factIds: [scoreOf(of, instrumentId), ...measuresOf(of, instrumentId, (type) => !isDrawdown(type))] },
    );
    const buffer = PRICE_BUFFER_PERCENT[of.kind];
    if (buffer > 0) triggers.push({ code: "price_above_buffer", instrumentId, factIds: [planned[1]!] });
    return { instrumentId, amount, quantity, lotSize: of.lotSize ?? FUND_LOT, priceBufferPercent: buffer, limitedBy, factIds: planned };
  });

  if (hold !== undefined) reasons.push({ code: hold, factIds: [] });
  for (const { of, because } of watch) {
    const instrumentId = add("watched", of);
    reasons.push({ code: because, instrumentId, factIds: because === "watch_unknown" ? [scoreOf(of, instrumentId)] : [] });
  }
  if (save !== undefined) {
    const instrumentId = save.for === null ? null : add("saving_target", save.for);
    const pace = save.months === null ? [] : [fact("saving_months", String(save.months), "months")];
    reasons.push({ code: "saving", instrumentId, factIds: [money("saving_required", save.required), money("saving_missing", save.missing), money("monthly_contribution", save.monthly), ...pace, ...(save.for === null ? [] : [priceOf(save.for, instrumentId!)])] });
    if (save.for !== null) triggers.push({ code: "price_or_minimum_changed", instrumentId, factIds: [priceOf(save.for, instrumentId!)] });
  }
  for (const review of reviews) {
    const holding = { instrumentId: exampleId("e", 1) };
    const [measured, about, unit] = review.code === "asset_class_over_limit" ? ["held_class_share", { subject: review.assetClass }, "percent"] as const
      : review.code === "issuer_over_limit" ? ["held_issuer_share", { subject: review.issuer }, "percent"] as const : ["held_risk_level", holding, "level"] as const;
    reasons.push({ code: review.code, instrumentId: "assetClass" in review || "issuer" in review ? null : holding.instrumentId, factIds: "actual" in review ? [fact(measured, review.actual, unit, about), fact(`${measured}_limit`, review.limit, unit, about)] : [] });
  }

  const available = cash.available ?? cash.requested;
  reasons.push({ code: "available_cash", factIds: [
    money("requested_amount", cash.requested), money("confirmed_free_cash", cash.free ?? cash.requested), money("available_cash", available),
    ...(cash.need === undefined ? [] : [money("liquidity_need", cash.need)]), ...(cash.committed === undefined ? [] : [money("committed_purchases", cash.committed)]), ...(cash.buffer === undefined ? [] : [money("cash_buffer", cash.buffer)]),
  ] });
  const { current, floor, expenses } = emergencyFund;
  const isFull = parseDecimal(current, 2) >= parseDecimal(emergencyFund.target, 2);
  reasons.push(floor === undefined
    ? { code: isFull ? "emergency_fund_complete" : "emergency_fund_below_target", factIds: [money("emergency_fund_current", current), money("emergency_fund_target", emergencyFund.target)] }
    : { code: "emergency_fund_below_floor", factIds: [money("emergency_fund_current", current), money("emergency_fund_floor", floor), money("monthly_expenses", expenses ?? floor)] });
  const remaining = allocations.reduce((left, { amount }) => left - parseDecimal(amount, 2), parseDecimal(available, 2));
  if (buy.length > 0 && remaining > 0n) reasons.push({ code: "remaining_cash", factIds: [money("remaining_cash", formatDecimal(remaining, 2))] });
  if (hasUnjudged) reasons.push({ code: "unjudged", factIds: [] });
  else if (action === "INSUFFICIENT_DATA") reasons.push({ code: "no_candidates", factIds: [] });

  if (instruments.length === 0) risks.push({ code: "inflation", factIds: [] });
  for (const kind of new Set(instruments.map(({ of }) => of.kind))) risks.push({ code: kind, factIds: [] });
  for (const { of, id: instrumentId } of instruments) {
    const fall = measuresOf(of, instrumentId, isDrawdown);
    const isTooDeep = Object.entries(of.measures ?? {}).some(([type, value]) => type.startsWith("max_drawdown") && -Number(value) > Number(acceptedLoss));
    if (fall.length > 0) risks.push({ code: "drawdown", instrumentId, factIds: [...fall, ...(isTooDeep ? [fact("largest_accepted_loss", acceptedLoss, "percent")] : [])] });
    if (of.maturesOn !== undefined || (of.lockUpMonths ?? 0) > 0) risks.push({ code: "illiquid", instrumentId, factIds: [] });
    if (of.kind === "retail_government_bond") risks.push({ code: "offering_window", instrumentId, factIds: [] });
  }

  assumptions.push({ code: "needed_by", factIds: [] });
  const targets = (Object.entries(target) as [AssetClass, string][]).filter(([, share]) => Number(share) > 0);
  if (targets.length > 0) assumptions.push({ code: "target_allocation", factIds: targets.map(([subject, share]) => fact("asset_class_target", share, "percent", { subject })) });
  if (prices !== null) assumptions.push({ code: "prices_from", factIds: [] });
  if (!hasOwnLimits) assumptions.push({ code: "default_limits", factIds: [] });
  if (save !== undefined && action === "ACCUMULATE_CASH") assumptions.push({ code: "saving_pace", factIds: [] });
  assumptions.push({ code: "no_forecast", factIds: [] });

  if (hasUnjudged || action === "INSUFFICIENT_DATA") triggers.push({ code: "data_completed", factIds: [] });
  if (prices !== null) triggers.push({ code: "prices_outdated", factIds: [] });
  triggers.push({ code: "profile_changed", factIds: [] }, { code: "review_due", factIds: [] });

  // Last, because their risks are not explained.
  for (const of of alternatives) scoreOf(of, add("alternative", of));

  return {
    id, category, title,
    input: {
      action, confidence: level, neededBy, reviewOn: "2027-01-24",
      prices: prices && { oldest: new Date(prices.oldest), newest: new Date(prices.newest), currentUntil: new Date(prices.until) },
      targetAllocation: target,
      instruments: instruments.map(({ of, id: instrumentId, role }) => ({
        id: instrumentId, name: of.name, symbol: of.symbol ?? null, assetClass: ASSET_CLASS_OF[of.kind], kind: of.kind, role, eligible: true,
        strengths: of.strengths ?? [], maturesOn: of.maturesOn ?? null, lockUpMonths: of.lockUpMonths ?? 0,
      })),
      allocations, findings, facts: [...facts.values()],
    },
  };
}

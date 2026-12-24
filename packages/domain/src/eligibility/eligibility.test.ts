import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, RISK_QUESTIONNAIRE } from "../profile/index.js";
import {
  candidateKindOf,
  DEFAULT_ELIGIBILITY_POLICY,
  ELIGIBILITY_REASONS,
  evaluateEligibility,
  MONTHS_UNTIL_USE,
  neededByWithoutGoal,
  type Candidate,
  type CandidateFacts,
  type EligibilityCode,
  type EligibilityContext,
  type EligibilityPolicy,
} from "./index.js";

const TODAY = "2026-12-24";
const NOW = new Date("2026-12-24T10:00:00+07:00");
const priceOf = (unitPrice: string, date = "2026-12-23") => ({ unitPrice, asOf: new Date(`${date}T00:00:00+07:00`) });
const FREE = { percent: "0", fixed: "0", minimum: "0" };
const rupiah = (amount: number) => BigInt(amount) * 100n;

const held = { instrumentId: "held", category: null };

const facts = (changes: Partial<CandidateFacts> = {}): CandidateFacts => ({
  minimumOrder: "10000",
  lotSize: "0.0001",
  fees: { buy: FREE, sell: FREE },
  riskLevel: 1,
  horizonMonthsMinimum: 0,
  liquidity: { access: "daily", settlementDays: 2, lockUpMonths: 0 },
  category: "Pasar uang",
  benchmark: "Deposito",
  couponRate: null,
  couponsPerYear: null,
  faceValue: null,
  maturityDate: null,
  rating: null,
  ...changes,
});

const moneyMarket: Candidate = { id: "mm", assetClass: "money_market_fund", symbol: null, name: "Dana Kas", issuer: "Manajer Satu", currency: "IDR", status: "active", verifiedOn: "2026-12-01", facts: facts(), price: priceOf("1500") };
const equityFund: Candidate = { ...moneyMarket, id: "ef", assetClass: "equity_fund", name: "Dana Saham", facts: facts({ riskLevel: 5, horizonMonthsMinimum: 60 }) };
const share: Candidate = {
  ...moneyMarket, id: "eq", assetClass: "equity", symbol: "CNTH", name: "Bank Contoh", issuer: "PT Bank Contoh",
  facts: facts({ minimumOrder: "0", lotSize: "100", riskLevel: 6, horizonMonthsMinimum: 60, category: "Keuangan", fees: { buy: { percent: "0.15", fixed: "0", minimum: "0" }, sell: FREE } }), price: priceOf("1000"),
};
const retailBond: Candidate = {
  ...moneyMarket, id: "gb", assetClass: "government_bond", symbol: "ORI026", name: "Obligasi Ritel", issuer: "Pemerintah",
  facts: facts({ minimumOrder: "1000000", lotSize: "1", riskLevel: 2, horizonMonthsMinimum: 24, couponRate: "6.25", couponsPerYear: 12, faceValue: "1000000", maturityDate: "2029-12-15" }), price: priceOf("1000000"),
};
const companyBond: Candidate = { ...retailBond, id: "cb", assetClass: "corporate_bond", symbol: "CNTH01", name: "Obligasi Contoh", issuer: "PT Bank Contoh", facts: { ...retailBond.facts, rating: "idAAA" } };

/** Someone with a full emergency fund, Rp 20 million to invest, and nothing that stands in the way. */
const context = (changes: Partial<EligibilityContext> = {}): EligibilityContext => ({
  evaluatedAt: NOW,
  today: TODAY,
  neededBy: "2036-12-24",
  goalStatus: "active",
  cash: {
    periodBudgetMinor: rupiah(20_000_000),
    confirmedFreeCashMinor: rupiah(20_000_000),
    upcomingNeedMinor: 0n,
    committedPurchasesMinor: 0n,
    requiredCashBufferMinor: 0n,
    monthlyExpensesMinor: rupiah(4_000_000),
    emergencyFundCurrentMinor: rupiah(12_000_000),
    emergencyFundTargetMinor: rupiah(12_000_000),
  },
  portfolio: { cashMinor: 0n, positions: [] },
  maxInstrumentRiskLevel: 7,
  knowledgeScore: 100,
  limits: DEFAULT_SETTINGS,
  ...changes,
});
const cash = (changes: Partial<EligibilityContext["cash"]>) => context({ cash: { ...context().cash, ...changes } });
const limits = (changes: Partial<EligibilityContext["limits"]>) => context({ limits: { ...DEFAULT_SETTINGS, ...changes } });
const everyKind: EligibilityPolicy = { ...DEFAULT_ELIGIBILITY_POLICY, enabledKinds: ["money_market_fund", "bond_fund", "equity_fund", "equity", "retail_government_bond", "tradable_government_bond", "corporate_bond"] };

const judge = (candidate: Candidate, given = context(), policy?: EligibilityPolicy) => evaluateEligibility(given, [candidate], policy).candidates[0]!;

describe("evaluateEligibility", () => {
  it.each([moneyMarket, equityFund, share, retailBond])("lets $name through when nothing stands in the way", (candidate) => {
    expect(judge(candidate)).toMatchObject({ id: candidate.id, eligible: true, reasons: [] });
  });

  const cases: [EligibilityCode, string, Candidate, EligibilityContext, { actual: string; limit: string | null }][] = [
    ["goal_not_active", "a paused goal", moneyMarket, context({ goalStatus: "paused" }), { actual: "paused", limit: "active" }],
    ["emergency_fund_below_floor", "less than a month of expenses", moneyMarket, cash({ emergencyFundCurrentMinor: rupiah(3_999_999) }), { actual: "3999999", limit: "4000000" }],
    ["emergency_fund_below_target", "an emergency fund that has to grow", equityFund, cash({ emergencyFundCurrentMinor: rupiah(4_000_000) }), { actual: "4000000", limit: "12000000" }],
    ["instrument_not_active", "a suspended instrument", moneyMarket, context(), { actual: "suspended", limit: "active" }],
    ["currency_not_supported", "another currency", moneyMarket, context(), { actual: "USD", limit: "IDR" }],
    ["kind_not_enabled", "a bond of a company", companyBond, context(), { actual: "corporate_bond", limit: null }],
    ["kind_not_enabled", "a government bond for banks", retailBond, context(), { actual: "tradable_government_bond", limit: null }],
    ["excluded_instrument", "an instrument on the list", moneyMarket, limits({ excludedInstrumentIds: ["MM"] }), { actual: "mm", limit: null }],
    ["excluded_issuer", "an issuer on the list, written another way", moneyMarket, limits({ excludedIssuers: ["  manajer  SATU "] }), { actual: "Manajer Satu", limit: null }],
    ["issuer_unknown", "a share of nobody knows whom", share, context(), { actual: "none", limit: null }],
    ["issuer_unknown", "a fund that a ban might be about", moneyMarket, limits({ excludedIssuers: ["Manajer Dua"] }), { actual: "none", limit: null }],
    ["metadata_unverified", "facts that nobody looked up", moneyMarket, context(), { actual: "none", limit: null }],
    ["metadata_incomplete", "facts that are missing", equityFund, context(), { actual: "riskLevel,benchmark", limit: null }],
    ["no_price", "no price", moneyMarket, context(), { actual: "none", limit: null }],
    ["price_stale", "a price of last week", moneyMarket, context(), { actual: "6", limit: "5" }],
    ["price_from_future", "a price of tomorrow", moneyMarket, context(), { actual: "2026-12-24T17:00:00.000Z", limit: "2026-12-24T03:00:00.000Z" }],
    ["risk_above_limit", "more risk than the profile allows", equityFund, context({ maxInstrumentRiskLevel: 4 }), { actual: "5", limit: "4" }],
    ["budget_drift", "a budget that has to be confirmed", moneyMarket, context({ behaviorSignals: ["budget_drift"] }), { actual: "none", limit: null }],
    ["risk_drift", "a risk that the profile has to be assessed for again", equityFund, context({ behaviorSignals: ["risk_drift"] }), { actual: "5", limit: "3" }],
    ["knowledge_too_low", "a share for someone who does not know shares", share, context({ knowledgeScore: 49 }), { actual: "49", limit: "50" }],
    ["horizon_too_short", "money that is needed too early", equityFund, context({ neededBy: "2031-12-23" }), { actual: "59", limit: "60" }],
    ["not_liquid_in_time", "money that is locked up for too long", moneyMarket, context({ neededBy: "2027-12-24" }), { actual: "2027-12-31", limit: "2027-12-24" }],
    ["not_liquid_in_time", "a bond that ends too late", retailBond, context({ neededBy: "2029-12-20" }), { actual: "2030-03-15", limit: "2029-12-20" }],
    ["matured", "a bond that has ended", retailBond, context(), { actual: TODAY, limit: TODAY }],
    ["below_minimum_purchase", "less money than one lot and its fee", share, context({ cash: { ...context().cash, confirmedFreeCashMinor: rupiah(100_149) }, portfolio: { cashMinor: rupiah(20_000_000), positions: [] } }), { actual: "100149", limit: "100150" }],
    ["asset_class_exposure", "too much of one class", equityFund, context({ portfolio: { cashMinor: 0n, positions: [{ ...held, assetClass: "equity_fund", issuer: null, valueMinor: rupiah(30_000_000) }] } }), { actual: "60.02", limit: "60" }],
    ["issuer_exposure", "too much of one company", share, context({ portfolio: { cashMinor: rupiah(20_000_000), positions: [{ ...held, assetClass: "corporate_bond", issuer: "pt bank contoh", valueMinor: rupiah(2_200_000) }] } }), { actual: "10.37", limit: "10" }],
  ];
  /** What has to change about the candidate itself, by the description of the case. */
  const changed: Record<string, Partial<Candidate>> = {
    "a suspended instrument": { status: "suspended" },
    "another currency": { currency: "USD" },
    "a government bond for banks": { symbol: "FR0100" },
    "a share of nobody knows whom": { issuer: null },
    "a fund that a ban might be about": { issuer: null },
    "facts that nobody looked up": { verifiedOn: null },
    "facts that are missing": { facts: facts({ riskLevel: null, benchmark: null }) },
    "no price": { price: null },
    "a price of last week": { price: priceOf("1500", "2026-12-18") },
    "a price of tomorrow": { price: priceOf("1500", "2026-12-25") },
    "money that is locked up for too long": { facts: facts({ liquidity: { access: "daily", settlementDays: 2, lockUpMonths: 12 } }) },
    "a bond that ends too late": { facts: { ...retailBond.facts, maturityDate: "2030-03-15", liquidity: { access: "at_maturity", settlementDays: 0, lockUpMonths: 0 } } },
    "a bond that has ended": { facts: { ...retailBond.facts, maturityDate: TODAY } },
  };

  it.each(cases)("gives %s for %s", (code, name, candidate, given, values) => {
    expect(judge({ ...candidate, ...changed[name] }, given)).toMatchObject({ eligible: false, reasons: [{ code, ...values }] });
  });

  it("has a case for every reason", () => {
    // Without money nothing can be bought either, so this one never comes alone.
    expect(judge(moneyMarket, cash({ requiredCashBufferMinor: rupiah(20_000_000) })).reasons).toEqual([
      { code: "no_investable_cash", actual: "20000000", limit: "20000000" },
      { code: "below_minimum_purchase", actual: "0", limit: "10000" },
    ]);
    expect(new Set([...cases.map(([code]) => code), "no_investable_cash"])).toEqual(new Set(Object.keys(ELIGIBILITY_REASONS)));
  });

  it("only holds back what is aggressive while the risk profile is in doubt", () => {
    const drifting = context({ behaviorSignals: ["fomo", "loss_aversion", "recency_bias", "risk_drift"] });
    const withRisk = (riskLevel: number) => judge({ ...moneyMarket, facts: facts({ riskLevel }) }, drifting).reasons.map(({ code }) => code);
    expect([1, 3, 4, 7].map(withRisk)).toEqual([[], [], ["risk_drift"], ["risk_drift"]]);
    expect(judge(equityFund, context({ behaviorSignals: ["fomo", "loss_aversion", "recency_bias"] })).eligible).toBe(true);
  });

  it("gives every reason, not only the first", () => {
    const worst: Candidate = { ...share, status: "suspended", currency: "USD", issuer: "Dilarang", verifiedOn: null, price: null, facts: facts({ riskLevel: 7, horizonMonthsMinimum: 60, category: null }) };
    const given = context({ goalStatus: "archived", neededBy: "2027-01-24", maxInstrumentRiskLevel: 2, knowledgeScore: 0, cash: { ...context().cash, emergencyFundCurrentMinor: 0n, periodBudgetMinor: 0n }, limits: { ...DEFAULT_SETTINGS, excludedInstrumentIds: ["eq"], excludedIssuers: ["dilarang"] } });
    expect(judge(worst, given, { ...everyKind, enabledKinds: [] }).reasons.map(({ code }) => code)).toEqual([
      "goal_not_active", "emergency_fund_below_floor", "emergency_fund_below_target", "no_investable_cash", "instrument_not_active", "currency_not_supported",
      "kind_not_enabled", "excluded_instrument", "excluded_issuer", "metadata_unverified", "metadata_incomplete", "no_price", "risk_above_limit", "knowledge_too_low", "horizon_too_short",
    ]);
  });

  it("only lets the money market through while the emergency fund grows", () => {
    const { candidates, cash: gate } = evaluateEligibility(cash({ emergencyFundCurrentMinor: rupiah(6_000_000) }), [moneyMarket, equityFund, share, retailBond]);
    expect(gate.allows).toBe("money_market");
    expect(candidates.filter(({ eligible }) => eligible).map(({ id }) => id)).toEqual(["mm"]);
  });

  it("does not need a goal", () => {
    expect(judge(moneyMarket, context({ goalStatus: null })).eligible).toBe(true);
  });

  it("accepts a value that is exactly at its limit", () => {
    expect(judge(equityFund, context({ neededBy: "2031-12-24", maxInstrumentRiskLevel: 5 })).eligible).toBe(true);
    expect(judge(share, context({ knowledgeScore: 50 })).eligible).toBe(true);
    expect(judge({ ...moneyMarket, price: priceOf("1500", "2026-12-19") }).eligible).toBe(true);
    expect(judge(moneyMarket, context({ neededBy: "2026-12-31" })).eligible).toBe(true);
    expect(judge(moneyMarket, context({ neededBy: "2026-12-30" })).reasons).toMatchObject([{ code: "not_liquid_in_time" }]);
    // Rp 100.000 of a portfolio of Rp 1.000.000, without a fee.
    const free = { ...share, facts: { ...share.facts, fees: { buy: FREE, sell: FREE } } };
    expect(judge(free, cash({ confirmedFreeCashMinor: rupiah(1_000_000) })).eligible).toBe(true);
    expect(judge(free, cash({ confirmedFreeCashMinor: rupiah(999_999) })).reasons).toEqual([{ code: "issuer_exposure", actual: "10.01", limit: "10" }]);
  });

  it("counts the cash of the ledger, or the money that is ready when that is more", () => {
    const positions = [{ ...held, assetClass: "equity_fund", issuer: null, valueMinor: rupiah(30_000_000) }] as const;
    expect(judge(equityFund, context({ portfolio: { cashMinor: rupiah(40_000_000), positions } })).eligible).toBe(true);
    expect(judge(equityFund, context({ portfolio: { cashMinor: rupiah(-5_000_000), positions } })).reasons).toMatchObject([{ code: "asset_class_exposure", actual: "60.02" }]);
  });

  it("limits the issuer of shares and company bonds only", () => {
    const all = [{ ...held, assetClass: "money_market_fund", issuer: "Manajer Satu", valueMinor: rupiah(50_000_000) }, { ...held, assetClass: "government_bond", issuer: "Pemerintah", valueMinor: rupiah(9_000_000) }] as const;
    const given = context({ portfolio: { cashMinor: 0n, positions: all } });
    expect(judge(moneyMarket, given).eligible).toBe(true);
    expect(judge(retailBond, given).eligible).toBe(true);
  });

  it("does not limit a class without a limit", () => {
    expect(judge(equityFund, context({ portfolio: { cashMinor: 0n, positions: [{ ...held, assetClass: "equity_fund", issuer: null, valueMinor: rupiah(90_000_000) }] }, limits: { ...DEFAULT_SETTINGS, maxAssetClassExposure: {} } })).eligible).toBe(true);
  });

  it("follows another policy", () => {
    expect(judge(companyBond, context(), everyKind).eligible).toBe(true);
    expect(judge(share, context({ knowledgeScore: 70 }), { ...everyKind, singleCompanyKnowledge: 71 }).reasons).toMatchObject([{ code: "knowledge_too_low", limit: "71" }]);
    expect(judge(moneyMarket, context(), { ...everyKind, emergencyFundFloorMonths: 4 }).reasons).toMatchObject([{ code: "emergency_fund_below_floor", limit: "16000000" }]);
    expect(judge(moneyMarket, context(), { ...everyKind, priceMaxAgeDays: { ...everyKind.priceMaxAgeDays, money_market_fund: 0 } }).reasons).toMatchObject([{ code: "price_stale", actual: "1", limit: "0" }]);
  });

  it("judges the share of a purchase that is still too expensive as if the money were there", () => {
    expect(judge(share, cash({ confirmedFreeCashMinor: rupiah(50_000) })).reasons).toEqual([
      { code: "below_minimum_purchase", actual: "50000", limit: "100150" },
      { code: "asset_class_exposure", actual: "100", limit: "30" },
      { code: "issuer_exposure", actual: "100", limit: "10" },
    ]);
  });

  it("does not accept a fund that ends on a day nobody knows", () => {
    const closed = { ...moneyMarket, facts: facts({ liquidity: { access: "at_maturity", settlementDays: 2, lockUpMonths: 0 } }) } as const;
    expect(judge(closed).reasons).toEqual([{ code: "metadata_incomplete", actual: "maturityDate", limit: null }]);
    expect(judge({ ...retailBond, facts: { ...retailBond.facts, maturityDate: null, liquidity: closed.facts.liquidity } }).reasons).toEqual([{ code: "metadata_incomplete", actual: "maturityDate", limit: null }]);
  });

  it("never offers cash", () => {
    expect(judge({ ...moneyMarket, assetClass: "cash" }).reasons.map(({ code }) => code)).toContain("kind_not_enabled");
  });

  it("tells what the smallest purchase takes, or that it cannot be known", () => {
    expect(judge(share).smallestPurchase).toEqual({ grossMinor: rupiah(100_000), feeMinor: rupiah(150), totalMinor: rupiah(100_150) });
    expect(judge({ ...share, price: null }).smallestPurchase).toBeNull();
    expect(judge({ ...share, facts: { ...share.facts, fees: null } }).smallestPurchase).toBeNull();
  });
});

describe("a candidate that is let through", () => {
  /** The same numbers each time, so a failure can be repeated. */
  function randomizer(seed: number) {
    let state = seed;
    return (maximum: number) => { state = (state * 16_807) % 2_147_483_647; return state % maximum; };
  }

  it("never breaks a limit", () => {
    const random = randomizer(20_261_224);
    const pick = <T>(...options: readonly T[]) => options[random(options.length)]!;
    /** Mostly the first one, so that enough candidates get through. */
    const mostly = <T>(usual: T, ...others: readonly T[]) => random(12) > 0 ? usual : pick(...others);
    const classes = ["money_market_fund", "bond_fund", "equity_fund", "equity", "government_bond", "corporate_bond"] as const;
    const issuers = ["Satu", "PT Dua"];
    const passed: Record<string, number> = {};

    /** Often a round amount, so that it can equal a minimum purchase exactly. */
    const amountOf = (maximum: number) => rupiah(pick(random(maximum), random(6) * 100_000));

    for (let round = 0; round < 8_000; round += 1) {
      const assetClass = pick(...classes, "equity", "corporate_bond");
      const isFund = assetClass.endsWith("_fund");
      const isBond = assetClass.endsWith("_bond");
      const candidate: Candidate = {
        id: pick("a", "b", "c"), assetClass, symbol: pick("ORI026", "FR0100", null), name: "Nama", issuer: mostly(pick(...issuers), null), currency: mostly("IDR", "USD"), status: mostly("active", "suspended", "matured"), verifiedOn: mostly("2026-12-01", null),
        price: mostly(priceOf(String(1 + random(isBond ? 1_100_000 : 5_000)), pick(`2026-12-${20 + random(5)}`, `2026-12-${String(5 + random(21)).padStart(2, "0")}`)), null),
        facts: {
          minimumOrder: mostly(String(random(4) * 100_000), null), lotSize: isFund ? "0.0001" : isBond ? "1" : "100", fees: mostly({ buy: { percent: pick("0", "0.15", "1"), fixed: pick("0", "2500"), minimum: pick("0", "10000") }, sell: FREE }, null),
          riskLevel: mostly(1 + random(7), null), horizonMonthsMinimum: mostly(random(48), null), liquidity: mostly({ access: pick("daily", "periodic", "at_maturity"), settlementDays: random(8), lockUpMonths: pick(0, 0, 12, 24) }, null),
          category: "Umum", benchmark: "Acuan", rating: isBond ? "idAA" : null, couponRate: isBond ? "6" : null, couponsPerYear: isBond ? 12 : null, faceValue: isBond ? "1000000" : null, maturityDate: isBond ? mostly(`${2027 + random(8)}-06-15`, "2026-12-24", null) : null,
        },
      };
      const positions = Array.from({ length: random(7) }, () => ({ ...held, assetClass: pick(...classes, "equity", "corporate_bond"), issuer: pick(...issuers.map((name) => name.toUpperCase()), null), valueMinor: rupiah(random(5_000_000)) }));
      const given = context({
        neededBy: `${2027 + random(7)}-${pick("01", "03", "05", "07", "09", "11")}-10`, goalStatus: mostly("active", null, "paused"), maxInstrumentRiskLevel: 3 + random(5), knowledgeScore: 30 + random(71), portfolio: { cashMinor: rupiah(random(20_000_000) - 2_000_000), positions },
        cash: { periodBudgetMinor: amountOf(9_000_000), confirmedFreeCashMinor: amountOf(9_000_000), upcomingNeedMinor: pick(0n, amountOf(500_000)), committedPurchasesMinor: pick(0n, amountOf(500_000)), requiredCashBufferMinor: pick(0n, amountOf(500_000)), monthlyExpensesMinor: rupiah(4_000_000), emergencyFundCurrentMinor: mostly(rupiah(12_000_000), rupiah(random(12_000_000))), emergencyFundTargetMinor: rupiah(12_000_000) },
        limits: { maxAssetClassExposure: Object.fromEntries(classes.map((name) => [name, String(20 + random(81))])), maxIssuerExposure: String(5 + random(40)), excludedInstrumentIds: pick([], ["B"]), excludedIssuers: pick([], ["satu"]) },
      });
      const policy = pick(DEFAULT_ELIGIBILITY_POLICY, everyKind);
      const result = judge(candidate, given, policy);
      expect(result.eligible).toBe(result.reasons.length === 0);
      if (!result.eligible) continue;
      passed[assetClass] = (passed[assetClass] ?? 0) + 1;

      // Everything below is worked out anew, with plain numbers instead of the functions under test.
      const { facts: known, price, issuer } = candidate;
      const { cash: money, portfolio } = given;
      const spendable = Number([money.periodBudgetMinor, money.confirmedFreeCashMinor - money.upcomingNeedMinor].reduce((left, right) => left < right ? left : right) - money.committedPurchasesMinor - money.requiredCashBufferMinor) / 100;
      const unitPrice = Number(price!.unitPrice);
      const minimum = Number(known.minimumOrder);
      const amount = isFund ? Math.max(minimum, unitPrice * 0.0001) : isBond ? Math.max(1, Math.ceil(minimum / 1_000_000)) * unitPrice : Math.max(1, Math.ceil(minimum / (unitPrice * 100))) * unitPrice * 100;
      const fee = known.fees!.buy;
      const charged = Math.max(amount * Number(fee.percent) / 100 + Number(fee.fixed), Number(fee.minimum));
      expect(amount + charged).toBeLessThanOrEqual(spendable + 0.02);
      expect(money.emergencyFundCurrentMinor >= (assetClass === "money_market_fund" ? money.monthlyExpensesMinor : money.emergencyFundTargetMinor)).toBe(true);
      expect([candidate.status, candidate.currency, given.goalStatus ?? "active"]).toEqual(["active", "IDR", "active"]);
      expect(candidate.verifiedOn).not.toBeNull();
      if (policy !== everyKind) expect(assetClass === "corporate_bond" || (assetClass === "government_bond" && candidate.symbol !== "ORI026")).toBe(false);
      expect(given.limits.excludedInstrumentIds.map((id) => id.toLowerCase())).not.toContain(candidate.id);
      expect(given.limits.excludedIssuers).not.toContain(issuer?.toLowerCase());
      const days = (NOW.getTime() - price!.asOf.getTime()) / 86_400_000;
      expect(days).toBeGreaterThanOrEqual(0);
      expect(days).toBeLessThanOrEqual((assetClass === "corporate_bond" ? 30 : assetClass === "government_bond" ? 14 : 5) + 1);
      expect(known.riskLevel).toBeLessThanOrEqual(given.maxInstrumentRiskLevel);
      const [year, month] = given.neededBy.split("-").map(Number) as [number, number];
      // The tenth of a month comes before the 24th, so the last month is never full.
      expect(known.horizonMonthsMinimum).toBeLessThanOrEqual((year - 2026) * 12 + month - 12 - 1);
      if (isBond) expect(known.maturityDate! > TODAY).toBe(true);
      if (known.liquidity!.access === "at_maturity") expect(known.maturityDate !== null && known.maturityDate <= given.neededBy).toBe(true);
      if (known.liquidity!.lockUpMonths > 0) expect(`${2026 + known.liquidity!.lockUpMonths / 12}-12-24` <= given.neededBy).toBe(true);

      const total = positions.reduce((sum, { valueMinor }) => sum + Number(valueMinor) / 100, Math.max(Number(portfolio.cashMinor) / 100, spendable)) - charged;
      const share = (matches: (position: (typeof positions)[number]) => boolean) => (positions.filter(matches).reduce((sum, { valueMinor }) => sum + Number(valueMinor) / 100, amount) / total) * 100;
      expect(share((position) => position.assetClass === assetClass)).toBeLessThanOrEqual(Number(given.limits.maxAssetClassExposure[assetClass]) + 0.001);
      if (assetClass === "equity" || assetClass === "corporate_bond") {
        expect(issuer).not.toBeNull();
        expect(given.knowledgeScore).toBeGreaterThanOrEqual(50);
        expect(share((position) => (position.assetClass === "equity" || position.assetClass === "corporate_bond") && position.issuer?.toLowerCase() === issuer!.toLowerCase())).toBeLessThanOrEqual(Number(given.limits.maxIssuerExposure) + 0.001);
      }
    }
    // The checks above mean little when hardly anything gets through.
    for (const assetClass of classes) expect(passed[assetClass], assetClass).toBeGreaterThan(8);
  });
});

describe("candidateKindOf", () => {
  const kind = (symbol: string | null, name = "Obligasi") => candidateKindOf({ assetClass: "government_bond", symbol, name });

  it.each(["ORI026", "ORI026T3", "ORI026-T3", "SR021", "sr021t5", "SBR013", "ST012T2", " ORI026 "])("takes %s for a retail bond", (symbol) => {
    expect(kind(symbol)).toBe("retail_government_bond");
  });

  it.each(["FR0100", "PBS036", "VR0034", "ORI", "ORIENT026", "SWR004", "XORI026", null])("takes %s for a tradable one", (symbol) => {
    expect(kind(symbol)).toBe("tradable_government_bond");
  });

  it("reads the name when the code is not filled in", () => {
    expect(kind(null, "ORI026")).toBe("retail_government_bond");
    expect(kind(null, "Bukan ORI026")).toBe("tradable_government_bond");
  });

  it("leaves other classes as they are", () => {
    expect(candidateKindOf({ assetClass: "corporate_bond", symbol: "ORI026", name: "" })).toBe("corporate_bond");
  });
});

describe("neededByWithoutGoal", () => {
  it("uses the shortest time that fits the answer", () => {
    expect(["under_1_year", "1_to_3_years", "3_to_5_years", "over_5_years"].map((answer) => neededByWithoutGoal(TODAY, { time_until_use: answer }))).toEqual([TODAY, "2027-12-24", "2029-12-24", "2031-12-24"]);
    expect(neededByWithoutGoal(TODAY, {})).toBeNull();
  });

  it("knows every answer of the questionnaire", () => {
    const question = RISK_QUESTIONNAIRE.questions.find(({ id }) => id === "time_until_use")!;
    expect(question.options.map(({ id }) => id)).toEqual(Object.keys(MONTHS_UNTIL_USE));
  });
});

describe("docs/eligibility.md", () => {
  const document = readFileSync(new URL("../../../../docs/eligibility.md", import.meta.url), "utf8");
  const rows = (heading: string) => (document.split(`## ${heading}`)[1] ?? "").split("\n## ")[0]!.split("\n").filter((line) => line.startsWith("| `")).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));

  it("explains every reason", () => {
    expect(rows("Alasan penolakan").map(([code]) => code)).toEqual(Object.keys(ELIGIBILITY_REASONS).map((code) => `\`${code}\``));
  });

  it("states the values of the policy", () => {
    const { enabledKinds, emergencyFundFloorMonths, singleCompanyKnowledge } = DEFAULT_ELIGIBILITY_POLICY;
    expect(rows("Jenis yang boleh direkomendasikan").map(([kind, enabled]) => [kind!.slice(1, -1), enabled])).toEqual([
      ...enabledKinds.map((kind) => [kind, "Ya"]), ["tradable_government_bond", "Tidak"], ["corporate_bond", "Tidak"],
    ]);
    expect(document).toContain(`${emergencyFundFloorMonths} bulan pengeluaran`);
    expect(document).toContain(`skor pengetahuan minimal ${singleCompanyKnowledge}`);
  });
});

import type { Investor } from "./investor.js";

const rupiah = (amount: number) => BigInt(amount) * 100n;

/** Three made-up people who want different things, so that weights are not fitted to one of them. */
export const INVESTORS: readonly Investor[] = [
  {
    id: "careful", name: "Hati-hati", monthlyContributionMinor: rupiah(1_000_000), monthlyExpensesMinor: rupiah(4_000_000),
    maxInstrumentRiskLevel: 3, knowledgeScore: 30, horizonMonths: 36, targetAllocation: { money_market_fund: "50", government_bond: "20", bond_fund: "30" },
  },
  {
    id: "balanced", name: "Seimbang", monthlyContributionMinor: rupiah(2_000_000), monthlyExpensesMinor: rupiah(5_000_000),
    maxInstrumentRiskLevel: 5, knowledgeScore: 60, horizonMonths: 60, targetAllocation: { money_market_fund: "20", bond_fund: "40", equity_fund: "40" },
  },
  {
    id: "bold", name: "Berani", monthlyContributionMinor: rupiah(3_000_000), monthlyExpensesMinor: rupiah(6_000_000),
    maxInstrumentRiskLevel: 7, knowledgeScore: 80, horizonMonths: 60, targetAllocation: { money_market_fund: "10", bond_fund: "20", equity_fund: "50", equity: "20" },
  },
];

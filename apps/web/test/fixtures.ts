import {
  FinancialBaselineSchema,
  InstrumentSchema,
  PortfolioContributionsSchema,
  PortfolioInstrumentSchema,
  PortfolioPerformanceSchema,
  PortfolioSummarySchema,
  PortfolioTransactionSchema,
  type FinancialBaseline,
  type Instrument,
  type PortfolioContributions,
  type PortfolioInstrument,
  type PortfolioPerformance,
  type PortfolioSummary,
  type PortfolioTransaction,
} from "@iuno/contracts";

/**
 * Checks a fixture against the API contract. It throws while the test file
 * loads, so a fixture that no longer matches fails the whole file.
 */
export function fixture<Output>(schema: { parse: (value: unknown) => Output }, value: Output): Output {
  return schema.parse(value);
}

const timestamp = "2026-12-20T03:00:00.000Z";

export const moneyMarketFund: PortfolioInstrument = fixture(PortfolioInstrumentSchema, {
  id: "00000000-0000-4000-8000-000000000001",
  externalId: "test:money-market",
  assetClass: "money_market_fund",
  symbol: "TMMF",
  name: "Test Money Market Fund",
  issuerOrManager: "Test Manager",
  currency: "IDR",
  status: "active",
});

/** As the catalog describes an instrument that nobody has verified yet. */
export const catalogInstrument = (instrument: PortfolioInstrument): Instrument => fixture(InstrumentSchema, {
  minimumOrder: null,
  lotSize: null,
  fees: null,
  riskLevel: null,
  horizonMonthsMinimum: null,
  liquidity: null,
  category: null,
  benchmark: null,
  couponRate: null,
  couponsPerYear: null,
  faceValue: null,
  maturityDate: null,
  rating: null,
  metadata: { status: "unverified", missing: ["minimumOrder", "lotSize", "fees", "riskLevel", "horizonMonthsMinimum", "liquidity"], source: null, verifiedOn: null },
  price: null,
  minimumPurchase: null,
  version: 1,
  updatedAt: timestamp,
  ...instrument,
});

export const deposit: PortfolioTransaction = fixture(PortfolioTransactionSchema, {
  id: "00000000-0000-4000-8000-000000000011",
  type: "cash_deposit",
  instrument: null,
  goalId: null,
  recommendationId: null,
  currency: "IDR",
  quantity: null,
  unitPrice: null,
  grossAmount: "500000.00",
  feeAmount: "0.00",
  taxAmount: "0.00",
  cashAmount: "500000.00",
  occurredAt: timestamp,
  notes: "Setoran awal",
  version: 3,
  createdAt: timestamp,
  updatedAt: timestamp,
  voidedAt: null,
});

export const subscription: PortfolioTransaction = fixture(PortfolioTransactionSchema, {
  ...deposit,
  id: "00000000-0000-4000-8000-000000000012",
  type: "subscription",
  instrument: moneyMarketFund,
  quantity: "131.280400",
  unitPrice: "1523.45670000",
  grossAmount: "200000.00",
  cashAmount: "-200000.00",
  notes: null,
  version: 1,
});

export const summary: PortfolioSummary = fixture(PortfolioSummarySchema, {
  currency: "IDR",
  asOf: timestamp,
  totalValue: "512500.00",
  investedAmount: "200000.00",
  cashBalance: "300000.00",
  unrealizedPnl: "12500.00",
  realizedPnl: "0.00",
  transactionCount: 2,
  holdings: [{
    instrument: moneyMarketFund,
    quantity: "131.280400",
    costBasis: "200000.00",
    averageUnitCost: "1523.45670000",
    latestUnitPrice: "1618.67000000",
    currentValue: "212500.00",
    unrealizedPnl: "12500.00",
    realizedPnl: "0.00",
    allocationPercent: "41.46",
    priceAsOf: timestamp,
    priceSource: "manual",
    priceQuality: "valid",
    maturedOn: null,
  }],
  allocation: [
    { assetClass: "cash", value: "300000.00", percent: "58.54" },
    { assetClass: "money_market_fund", value: "212500.00", percent: "41.46" },
  ],
  incomeAndCosts: { dividends: "0", coupons: "0", fees: "0", taxes: "0", byInstrument: [] },
  cashIncomplete: null,
  allocationDrift: null,
});

export const emptySummary: PortfolioSummary = fixture(PortfolioSummarySchema, {
  currency: "IDR",
  asOf: timestamp,
  totalValue: "0.00",
  investedAmount: "0.00",
  cashBalance: "0.00",
  unrealizedPnl: "0.00",
  realizedPnl: "0.00",
  transactionCount: 0,
  holdings: [],
  allocation: [],
  incomeAndCosts: { dividends: "0", coupons: "0", fees: "0", taxes: "0", byInstrument: [] },
  cashIncomplete: null,
  allocationDrift: null,
});

/** What the summary above grew from, with a price for every day. */
export const performance: PortfolioPerformance = fixture(PortfolioPerformanceSchema, {
  currency: "IDR",
  period: "all",
  from: "2026-12-18",
  to: "2026-12-20",
  interval: "day",
  points: [
    { date: "2026-12-18", value: "500000", netDeposits: "500000", priceCoverage: "complete" },
    { date: "2026-12-19", value: "506250.5", netDeposits: "500000", priceCoverage: "complete" },
    { date: "2026-12-20", value: "512500", netDeposits: "500000", priceCoverage: "complete" },
  ],
  openingValue: "0",
  closingValue: "512500",
  netDeposits: "500000",
  gain: "12500",
  returnPercent: "2.5",
  annualizedReturnPercent: null,
  dailyVolatilityPercent: null,
  annualizedVolatilityPercent: null,
  maxDrawdown: { percent: "0", peakDate: "2026-12-18", troughDate: "2026-12-18" },
  priceCoverage: { status: "complete", completeDays: 3, totalDays: 3, incomplete: [] },
  assumedDeposits: "0",
});

export const emptyPerformance: PortfolioPerformance = fixture(PortfolioPerformanceSchema, {
  ...performance,
  from: null,
  points: [],
  closingValue: "0",
  netDeposits: "0",
  gain: "0",
  returnPercent: null,
  maxDrawdown: null,
  priceCoverage: { status: "complete", completeDays: 0, totalDays: 0, incomplete: [] },
});

/** Twelve months up to this one, with these deposits in the last of them. */
export const makeContributions = (deposits: string[], overrides: Partial<PortfolioContributions> = {}): PortfolioContributions => fixture(PortfolioContributionsSchema, {
  currency: "IDR",
  months: Array.from({ length: 12 }, (_, index) => ({ month: `2026-${String(index + 1).padStart(2, "0")}`, deposits: deposits.at(index - 12) ?? "0" })),
  firstMonth: "2026-12",
  streak: 1,
  ...overrides,
});

export const contributions = makeContributions(["500000"]);
export const emptyContributions = makeContributions([], { firstMonth: null, streak: 0 });

export const baseline: FinancialBaseline = fixture(FinancialBaselineSchema, {
  id: "00000000-0000-4000-8000-000000000021",
  version: 2,
  currency: "IDR",
  monthlyIncome: "2200000",
  monthlyExpenses: "1500000",
  totalDebt: "0",
  emergencyFundCurrent: "1000000.5",
  emergencyFundTarget: "4500000",
  emergencyFundTargetIsDefault: true,
  investableBudget: "200000",
  liquidityNeed: "0",
  effectiveFrom: timestamp,
  effectiveTo: null,
  recordedAt: timestamp,
  warnings: [],
});

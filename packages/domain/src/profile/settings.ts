/**
 * What applies until the user chooses something else. The meaning of each
 * setting and the reason for its default are in `docs/settings.md`.
 */
export const DEFAULT_SETTINGS = {
  /** Largest share of the portfolio in percent. Cash is never limited. */
  maxAssetClassExposure: {
    money_market_fund: "100",
    government_bond: "80",
    bond_fund: "80",
    equity_fund: "60",
    equity: "30",
    corporate_bond: "20",
  },
  maxIssuerExposure: "10",
  excludedInstrumentIds: [] as string[],
  excludedIssuers: [] as string[],
  cashBuffer: "0",
  /** Does nothing without a consent and a key. */
  aiEnabled: true,
  /** Null for the default of the server. */
  aiModel: null,
  /** Null for none: nothing goes to another provider by itself. */
  aiBackupModel: null,
  monthlyAiBudget: "75000",
  retentionDays: {
    assistantConversations: 90,
    deletedJournals: 30,
    aiUsageLogs: 365,
    exports: 7,
    syncPayloads: 30,
  },
  behaviorSignals: {
    fomo: true,
    loss_aversion: true,
    recency_bias: true,
    risk_drift: true,
    budget_drift: true,
  },
};

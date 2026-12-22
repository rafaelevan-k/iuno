import type { AssetClass, PortfolioTransactionType } from "@iuno/contracts";

export type TransactionType = PortfolioTransactionType;

export const TYPE_LABELS = {
  buy: "Beli saham/obligasi",
  sell: "Jual saham/obligasi",
  subscription: "Subscription reksa dana",
  redemption: "Redemption reksa dana",
  dividend: "Dividen",
  coupon: "Kupon",
  fee: "Biaya",
  tax: "Pajak",
  cash_deposit: "Setoran kas",
  cash_withdrawal: "Penarikan kas",
} as const satisfies Record<TransactionType, string>;

/** How the choices are grouped. */
export const TYPE_GROUPS: readonly { label: string; types: readonly TransactionType[] }[] = [
  { label: "Kas", types: ["cash_deposit", "cash_withdrawal"] },
  { label: "Reksa dana", types: ["subscription", "redemption"] },
  { label: "Saham dan obligasi", types: ["buy", "sell"] },
  { label: "Pendapatan", types: ["dividend", "coupon"] },
  { label: "Potongan terpisah", types: ["fee", "tax"] },
];

export const AMOUNT_LABELS: Record<TransactionType, string> = {
  buy: "Nominal pembelian",
  sell: "Nominal penjualan",
  subscription: "Nominal pembelian",
  redemption: "Nominal pencairan",
  dividend: "Nominal dividen",
  coupon: "Nominal kupon",
  fee: "Nominal biaya",
  tax: "Nominal pajak",
  cash_deposit: "Nominal setoran",
  cash_withdrawal: "Nominal penarikan",
};

/** The button of a row in the list, which gets the focus back from what it opened. */
export const transactionButtonId = (id: string) => `transaction-${id}`;

export const isFundType = (type: TransactionType) => type === "subscription" || type === "redemption";

const FUNDS = ["money_market_fund", "bond_fund", "equity_fund"] as const;
const SECURITIES = ["equity", "government_bond", "corporate_bond"] as const;

/** What a transaction of this type is usually about. */
export function assetClassesOf(type: TransactionType): readonly Exclude<AssetClass, "cash">[] {
  if (isFundType(type)) return FUNDS;
  if (type === "coupon") return ["government_bond", "corporate_bond"];
  return type === "dividend" ? ["equity", ...FUNDS] : SECURITIES;
}

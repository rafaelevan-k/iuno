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
} as const;

export type TransactionType = keyof typeof TYPE_LABELS;

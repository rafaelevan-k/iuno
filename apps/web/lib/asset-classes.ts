import type { AssetClass } from "@iuno/contracts";

/** The names that the API uses in its messages too. */
export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  cash: "Kas",
  money_market_fund: "Reksa dana pasar uang",
  bond_fund: "Reksa dana obligasi",
  equity_fund: "Reksa dana saham",
  government_bond: "Obligasi negara",
  corporate_bond: "Obligasi korporasi",
  equity: "Saham",
};

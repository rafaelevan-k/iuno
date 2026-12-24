import type { AssetClass } from "@iuno/contracts";

/** What can be bought, so without cash. The API uses these names in its messages too. */
export const INSTRUMENT_CLASS_LABELS: Record<Exclude<AssetClass, "cash">, string> = {
  money_market_fund: "Reksa dana pasar uang",
  bond_fund: "Reksa dana obligasi",
  equity_fund: "Reksa dana saham",
  government_bond: "Obligasi negara",
  corporate_bond: "Obligasi korporasi",
  equity: "Saham",
};

/** Funds have a NAV where everything else has a price. */
export const isFund = (assetClass: AssetClass) => assetClass.endsWith("_fund");

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = { cash: "Kas", ...INSTRUMENT_CLASS_LABELS };

/** What stands below the name of an instrument. */
export const describeInstrument = ({ symbol, assetClass }: { symbol?: string | null; assetClass: AssetClass }) => `${symbol ? `${symbol}, ` : ""}${ASSET_CLASS_LABELS[assetClass]}`;

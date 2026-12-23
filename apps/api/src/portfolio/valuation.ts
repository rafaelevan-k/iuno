import { PROBLEM_CODES, type PortfolioHolding } from "@iuno/contracts";
import type { CorporateActionRow, LatestMarketSnapshotRow, PortfolioTransactionRow } from "@iuno/db";
import { adjustUnitPrice, calculateUnitsValue, type HoldingCostBasis, type UnitAction } from "@iuno/domain/portfolio";
import { describePriceQuality, type PriceMaxAge } from "@iuno/domain/prices";

import { ApiError } from "../http/errors.js";
import { startOfJakartaDate } from "../jakarta-time.js";
import { parseUnitPrice } from "./amounts.js";

export type HoldingPriceQuality = PortfolioHolding["priceQuality"];
type InstrumentRow = NonNullable<PortfolioTransactionRow["instrument"]>;
/** `source` is empty when it is only what the user last paid or got. */
type HoldingPrice = { unitPrice: string; asOf: Date; marketSnapshotId: string | null } & ({ source: string; qualityStatus: string } | { source: null; qualityStatus: null });

export type ValuedPosition = {
  holding: HoldingCostBasis;
  instrument: InstrumentRow;
  price: HoldingPrice | null;
  priceQuality: HoldingPriceQuality;
  maturedOn: string | null;
  /** In the units of the moment that is valued. */
  latestPrice: bigint;
  currentValue: bigint;
};

const usableSnapshotQualities = new Set<string>(["valid", "warning", "stale"] satisfies HoldingPriceQuality[]);

export type ValuationSources = {
  valuedAt: Date;
  instruments: ReadonlyMap<string, InstrumentRow>;
  corporateActions: readonly CorporateActionRow[];
  unitActions: readonly UnitAction[];
  /** The newest market price at that moment. */
  priceOf: (instrumentId: string) => LatestMarketSnapshotRow | undefined;
  /** The newest transaction with a price at that moment. */
  lastTradeOf: (instrumentId: string) => PortfolioTransactionRow | undefined;
  priceMaxAge?: PriceMaxAge | undefined;
};

/** What a unit is worth: its principal once the bond was repaid, else the market price, else what was last paid. */
function findPrice(maturity: CorporateActionRow | undefined, snapshot: LatestMarketSnapshotRow | undefined, lastTrade: PortfolioTransactionRow | undefined): HoldingPrice | null {
  if (maturity !== undefined && maturity.principalPerUnit !== null) {
    return { unitPrice: maturity.principalPerUnit, asOf: startOfJakartaDate(maturity.effectiveDate), source: maturity.source, qualityStatus: "valid", marketSnapshotId: null };
  }
  if (snapshot !== undefined && usableSnapshotQualities.has(snapshot.qualityStatus)) {
    const { unitPrice, asOf, source, qualityStatus, id } = snapshot;
    return { unitPrice, asOf, source, qualityStatus, marketSnapshotId: id };
  }
  return lastTrade?.unitPrice == null ? null : { unitPrice: lastTrade.unitPrice, asOf: lastTrade.occurredAt, source: null, qualityStatus: null, marketSnapshotId: null };
}

/** What everything that is held was worth at one moment. */
export function valueHoldings(holdings: readonly HoldingCostBasis[], { valuedAt, instruments, corporateActions, unitActions, priceOf, lastTradeOf, priceMaxAge }: ValuationSources): ValuedPosition[] {
  return holdings.filter(({ quantityMicros }) => quantityMicros > 0n).map((holding) => {
    const { instrumentId, quantityMicros } = holding;
    const instrument = instruments.get(instrumentId);
    if (instrument === undefined) throw new ApiError(PROBLEM_CODES.portfolioConflict, "Referensi instrumen portofolio tidak tersedia.");
    // An action that is announced but not in effect yet changes nothing so far.
    const maturity = corporateActions.find((action) => action.instrumentId === instrumentId && action.type === "bond_maturity"
      && startOfJakartaDate(action.effectiveDate) <= valuedAt);
    const price = findPrice(maturity, priceOf(instrumentId), lastTradeOf(instrumentId));
    const latestPrice = price === null ? 0n : adjustUnitPrice(
      parseUnitPrice(price.unitPrice),
      { pricedAt: price.asOf, wantedAt: valuedAt },
      unitActions.filter((action) => action.instrumentId === instrumentId),
    );
    return {
      holding,
      instrument,
      price,
      // Without a usable market price the last recorded price is only a placeholder.
      priceQuality: price === null || price.qualityStatus === null ? "unavailable"
        // What the issuer repays does not become outdated.
        : maturity !== undefined ? "valid"
          : describePriceQuality({ asOf: price.asOf, qualityStatus: price.qualityStatus, assetClass: instrument.assetClass }, valuedAt, priceMaxAge),
      maturedOn: maturity?.effectiveDate ?? null,
      latestPrice,
      currentValue: calculateUnitsValue(quantityMicros, latestPrice),
    };
  });
}

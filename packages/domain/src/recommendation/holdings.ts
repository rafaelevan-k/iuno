import { isSingleCompany, type EligibilityContext, type Position } from "../eligibility/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import { shareAboveLimit } from "../internal/shares.js";
import { normalizeWords } from "../internal/words.js";

/** Something that the user has, with what tells whether it still fits. */
export type Holding = Position & Readonly<{
  name: string;
  riskLevel: number | null;
  /** The issuer has paid the principal back. */
  isRepaid: boolean;
  /** Null when only the last transaction tells what it is worth. */
  pricedAt: Date | null;
  isPriceCurrent: boolean;
}>;

/** Why something that is already held needs attention. A limit is a percentage or a risk level. */
export type HoldingReview =
  | Readonly<{ code: "asset_class_over_limit"; assetClass: InstrumentClass; actual: string; limit: string }>
  | Readonly<{ code: "issuer_over_limit"; issuer: string; actual: string; limit: string }>
  | Readonly<{ code: "risk_above_limit"; instrumentId: string; actual: string; limit: string }>
  | Readonly<{ code: "repaid"; instrumentId: string }>;

const compareText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

function sumBy<Key>(holdings: readonly Holding[], keyOf: (holding: Holding) => Key | null) {
  const sums = new Map<Key, bigint>();
  for (const holding of holdings) {
    const key = keyOf(holding);
    if (key !== null) sums.set(key, (sums.get(key) ?? 0n) + holding.valueMinor);
  }
  return sums;
}

/** Everything that breaks a limit without buying anything. The same limits rule out candidates. */
export function reviewHoldings(
  given: readonly Holding[],
  { portfolioValueMinor, limits, maxInstrumentRiskLevel }: Readonly<{ portfolioValueMinor: bigint }> & Pick<EligibilityContext, "limits" | "maxInstrumentRiskLevel">,
): HoldingReview[] {
  const holdings = [...given].sort((left, right) => compareText(left.instrumentId, right.instrumentId));
  // What was repaid is money by now, and only has to be recorded as such.
  const invested = holdings.filter(({ isRepaid }) => !isRepaid);
  const names = new Map<string, string>();
  const issuers = sumBy(invested, ({ assetClass, issuer }) => {
    if (issuer === null || !isSingleCompany(assetClass)) return null;
    const key = normalizeWords(issuer);
    if (!names.has(key)) names.set(key, issuer);
    return key;
  });
  return [
    ...[...sumBy(invested, ({ assetClass }) => assetClass)].flatMap(([assetClass, valueMinor]): HoldingReview[] => {
      const limit = limits.maxAssetClassExposure[assetClass];
      const actual = limit === undefined ? null : shareAboveLimit(valueMinor, portfolioValueMinor, limit);
      return actual === null || limit === undefined ? [] : [{ code: "asset_class_over_limit", assetClass, actual, limit }];
    }),
    ...[...issuers].flatMap(([key, valueMinor]): HoldingReview[] => {
      const actual = shareAboveLimit(valueMinor, portfolioValueMinor, limits.maxIssuerExposure);
      return actual === null ? [] : [{ code: "issuer_over_limit", issuer: names.get(key)!, actual, limit: limits.maxIssuerExposure }];
    }),
    ...invested.flatMap(({ instrumentId, riskLevel }): HoldingReview[] =>
      riskLevel === null || riskLevel <= maxInstrumentRiskLevel ? [] : [{ code: "risk_above_limit", instrumentId, actual: String(riskLevel), limit: String(maxInstrumentRiskLevel) }]),
    ...holdings.flatMap(({ instrumentId, isRepaid }): HoldingReview[] => isRepaid ? [{ code: "repaid", instrumentId }] : []),
  ];
}

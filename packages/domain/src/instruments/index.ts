export { assessComparison, type ComparedFact, type ComparedInstrument, type Comparison, type ComparisonIssue } from "./comparison.js";
export { factApplies, findMissingFacts, type InstrumentClass, type InstrumentFact, type InstrumentFacts } from "./metadata.js";
export {
  calculateLotsValue,
  calculateOrderFee,
  calculateSmallestPurchase,
  countSmallestLots,
  createFeeCalculator,
  isBoughtByAmount,
  type OrderFee,
  type PurchaseTerms,
  type SmallestPurchase,
} from "./purchase.js";

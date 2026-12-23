import { parseDecimal } from "../decimal/index.js";
import { candidateKindOf, type Candidate } from "../eligibility/index.js";
import { calculateLotsValue, calculateSmallestPurchase, countSmallestLots, createFeeCalculator, isBoughtByAmount } from "../instruments/index.js";
import { QUANTITY_FRACTION_DIGITS, QUANTITY_SCALE, UNIT_PRICE_FRACTION_DIGITS, UNIT_PRICE_SCALE } from "../portfolio/index.js";
import { AMOUNT_STEP_MINOR, PRICE_BUFFER_PERCENT } from "./rules.js";

export type Order = Readonly<{
  quantityMicros: bigint;
  /** At the price that is known now. */
  grossMinor: bigint;
  /** Kept aside for a higher price. */
  priceBufferMinor: bigint;
  /** For the amount including the buffer. */
  feeMinor: bigint;
  /** All of it together, so the most that this order can take. */
  totalMinor: bigint;
}>;

/** The orders that are possible for one candidate, counted in lots or in round amounts. */
export type OrderSizes = Readonly<{
  isByAmount: boolean;
  smallest: bigint;
  /** What one more lot or round amount takes, without the fee. */
  unitMinor: bigint;
  size: (units: bigint) => Order;
}>;

/** Nothing when a fact or the price is unknown. */
export function createOrderSizes(candidate: Candidate): OrderSizes | null {
  const { assetClass, price, facts: { minimumOrder, lotSize, fees, faceValue } } = candidate;
  if (price === null || minimumOrder === null || lotSize === null || fees === null) return null;
  const terms = { assetClass, minimumOrder, lotSize, faceValue, buyFee: fees.buy };
  const feeFor = createFeeCalculator(fees.buy);
  const lotMicros = parseDecimal(lotSize, QUANTITY_FRACTION_DIGITS);
  const unitPrice = parseDecimal(price.unitPrice, UNIT_PRICE_FRACTION_DIGITS);

  if (isBoughtByAmount(assetClass)) {
    return {
      isByAmount: true,
      smallest: (calculateSmallestPurchase(terms, price.unitPrice).grossMinor + AMOUNT_STEP_MINOR - 1n) / AMOUNT_STEP_MINOR,
      unitMinor: AMOUNT_STEP_MINOR,
      size(units) {
        const grossMinor = units * AMOUNT_STEP_MINOR;
        const feeMinor = feeFor(grossMinor);
        const lots = (grossMinor * QUANTITY_SCALE * UNIT_PRICE_SCALE) / (lotMicros * unitPrice);
        return { quantityMicros: lots * lotMicros, grossMinor, priceBufferMinor: 0n, feeMinor, totalMinor: grossMinor + feeMinor };
      },
    };
  }

  const highestPrice = (unitPrice * BigInt(100 + PRICE_BUFFER_PERCENT[candidateKindOf(candidate)]) + 99n) / 100n;
  return {
    isByAmount: false,
    smallest: countSmallestLots(terms, price.unitPrice),
    unitMinor: calculateLotsValue(1n, lotMicros, highestPrice),
    size(units) {
      const grossMinor = calculateLotsValue(units, lotMicros, unitPrice);
      const highestMinor = calculateLotsValue(units, lotMicros, highestPrice);
      const feeMinor = feeFor(highestMinor);
      return { quantityMicros: units * lotMicros, grossMinor, priceBufferMinor: highestMinor - grossMinor, feeMinor, totalMinor: highestMinor + feeMinor };
    },
  };
}

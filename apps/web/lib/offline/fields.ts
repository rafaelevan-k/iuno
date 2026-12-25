import type { CreatePortfolioTransaction, JournalEntry, PortfolioTransaction, WriteJournalEntry } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";

/** Without the zeros that the database adds. */
export const canonicalDecimal = (value: string, fractionDigits: number) => formatDecimal(parseDecimal(value, fractionDigits), fractionDigits);

/** What is written down about a transaction, as a change sends it. */
export const fieldsOfTransaction = ({ type, currency, instrument, goalId, recommendationId, quantity, unitPrice, grossAmount, feeAmount, taxAmount, occurredAt, notes }: PortfolioTransaction): CreatePortfolioTransaction => ({
  type,
  currency,
  grossAmount: canonicalDecimal(grossAmount, MONEY_FRACTION_DIGITS),
  feeAmount: canonicalDecimal(feeAmount, MONEY_FRACTION_DIGITS),
  taxAmount: canonicalDecimal(taxAmount, MONEY_FRACTION_DIGITS),
  occurredAt,
  ...(instrument ? { instrumentId: instrument.id } : {}),
  ...(quantity === null ? {} : { quantity: canonicalDecimal(quantity, QUANTITY_FRACTION_DIGITS) }),
  ...(unitPrice === null ? {} : { unitPrice: canonicalDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS) }),
  ...(goalId === null ? {} : { goalId }),
  ...(recommendationId === null ? {} : { recommendationId }),
  ...(notes === null ? {} : { notes }),
});

export const fieldsOfEntry = ({ thesis, expectation, emotion, reviewOn, instrument, transaction, recommendation, aiAllowed }: JournalEntry): WriteJournalEntry => ({
  thesis,
  expectation,
  emotion,
  reviewOn,
  instrumentId: instrument?.id ?? null,
  transactionId: transaction?.id ?? null,
  recommendationId: recommendation?.id ?? null,
  aiAllowed,
});

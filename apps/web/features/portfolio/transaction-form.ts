import {
  AssetClassSchema,
  INSTRUMENT_TRANSACTION_TYPES,
  PortfolioTransactionTypeSchema,
  QuantityAmountSchema,
  UNIT_TRANSACTION_TYPES,
  UnitPriceSchema,
  type CreatePortfolioTransaction,
  type PortfolioTransaction,
} from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { calculatedFigureDigits, calculateTradeFigure, checkGrossAmount, MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS, type TradeFigures } from "@iuno/domain/portfolio";
import { z } from "zod";
import { formatMoney, fromJakartaInput, signOf, toJakartaInput } from "@/lib/format";
import { isFund } from "@/lib/asset-classes";
import type { KnownInstrument } from "@/lib/instrument-search";
import { assetClassesOf, isFundType, type TransactionType } from "./transaction-types";

/** Clocks differ a little, and the form is precise to the minute. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;

/** Only what the chosen type uses is checked and sent. */
export const TransactionFormSchema = z.object({
  type: PortfolioTransactionTypeSchema,
  /** Empty until one is chosen, and for a new instrument. */
  instrumentId: z.string(),
  isNewInstrument: z.boolean(),
  instrumentName: z.string(),
  instrumentSymbol: z.string(),
  assetClass: AssetClassSchema.exclude(["cash"]),
  quantity: z.string(),
  unitPrice: z.string(),
  grossAmount: z.string(),
  feeAmount: z.string(),
  taxAmount: z.string(),
  /** In Jakarta, as a `datetime-local` input has it. */
  occurredAt: z.string(),
  /** Empty for none. */
  goalId: z.string(),
  /** Not shown, but a correction has to keep it. Empty for none. */
  recommendationId: z.string(),
  notes: z.string().max(500, "Catatan paling panjang 500 karakter."),
}).superRefine((form, context) => {
  const reject = (path: keyof typeof form, message: string) => context.addIssue({ code: "custom", path: [path], message });

  if (INSTRUMENT_TRANSACTION_TYPES.has(form.type)) {
    if (form.isNewInstrument) {
      if (form.instrumentName.trim().length < 2) reject("instrumentName", "Isi nama instrumennya.");
    } else if (form.instrumentId === "") reject("instrumentId", "Pilih instrumennya, atau catat sebagai instrumen baru.");
  }
  if (UNIT_TRANSACTION_TYPES.has(form.type)) {
    if (!QuantityAmountSchema.safeParse(form.quantity).success) reject("quantity", "Isi jumlah unitnya.");
    if (!UnitPriceSchema.safeParse(form.unitPrice).success || signOf(form.unitPrice) === 0) reject("unitPrice", "Isi harga per unitnya.");
  }
  if (form.grossAmount === "" || signOf(form.grossAmount) === 0) reject("grossAmount", "Isi nominalnya.");
  else {
    const expected = expectedGross(form);
    if (expected !== null) reject("grossAmount", `Tidak cocok dengan unit × harga, yang hasilnya ${formatMoney(expected)}.`);
  }
  const occurredAt = Date.parse(form.occurredAt === "" ? "" : fromJakartaInput(form.occurredAt));
  if (Number.isNaN(occurredAt)) reject("occurredAt", "Isi waktu transaksinya.");
  else if (occurredAt > Date.now() + CLOCK_TOLERANCE_MS) reject("occurredAt", "Waktunya belum terjadi. Catat setelah transaksinya berjalan.");
});

export type TransactionForm = z.infer<typeof TransactionFormSchema>;

export type TradeField = keyof TradeFigures;
export const TRADE_FIELDS = ["quantity", "unitPrice", "grossAmount"] as const satisfies readonly TradeField[];

/** What units × price gives, when the recorded amount is too far from it. */
export function expectedGross({ type, quantity, unitPrice, grossAmount }: Pick<TransactionForm, "type" | TradeField>): string | null {
  if (!UNIT_TRANSACTION_TYPES.has(type) || [quantity, unitPrice, grossAmount].some((figure) => signOf(figure) === 0)) return null;
  const { matches, expectedGrossMinor } = checkGrossAmount({ quantity, unitPrice, grossAmount });
  return matches ? null : formatDecimal(expectedGrossMinor, MONEY_FRACTION_DIGITS);
}

/** "" while the other two do not tell it. */
export function calculate(missing: TradeField, figures: Pick<TransactionForm, "type" | TradeField>): string {
  const others = TRADE_FIELDS.filter((field) => field !== missing);
  if (others.some((field) => signOf(figures[field]) === 0)) return "";
  return calculateTradeFigure(missing, figures, calculatedFigureDigits(isFundType(figures.type))) ?? "";
}

const canonical = (value: string | null, fractionDigits: number) => value === null ? "" : formatDecimal(parseDecimal(value, fractionDigits), fractionDigits);
const optionalMoney = (value: string) => signOf(value) === 0 ? "" : canonical(value, MONEY_FRACTION_DIGITS);

export function emptyForm(type: TransactionType, goalId = ""): TransactionForm {
  return {
    type, goalId, recommendationId: "", instrumentId: "", isNewInstrument: false, instrumentName: "", instrumentSymbol: "", assetClass: assetClassesOf(type)[0] ?? "equity",
    quantity: "", unitPrice: "", grossAmount: "", feeAmount: "", taxAmount: "", occurredAt: toJakartaInput(new Date()), notes: "",
  };
}

/** A purchase that follows a recommendation the user accepted. */
export type FollowedPurchase = {
  recommendationId: string;
  instrument: KnownInstrument;
  /** Null when it is not known how much went to this one. */
  amount: string | null;
};

/** Units and price stay empty: only the user's own confirmation has the real ones. */
export const formFollowing = ({ recommendationId, instrument, amount }: FollowedPurchase, goalId: string | undefined): TransactionForm => ({
  ...emptyForm(isFund(instrument.assetClass) ? "subscription" : "buy", goalId),
  recommendationId,
  instrumentId: instrument.id,
  grossAmount: canonical(amount, MONEY_FRACTION_DIGITS),
});

export const formOf = (entry: PortfolioTransaction): TransactionForm => ({
  ...emptyForm(entry.type, entry.goalId ?? ""),
  recommendationId: entry.recommendationId ?? "",
  instrumentId: entry.instrument?.id ?? "",
  quantity: canonical(entry.quantity, QUANTITY_FRACTION_DIGITS),
  unitPrice: canonical(entry.unitPrice, UNIT_PRICE_FRACTION_DIGITS),
  grossAmount: canonical(entry.grossAmount, MONEY_FRACTION_DIGITS),
  feeAmount: optionalMoney(entry.feeAmount),
  taxAmount: optionalMoney(entry.taxAmount),
  occurredAt: toJakartaInput(new Date(entry.occurredAt)),
  notes: entry.notes ?? "",
});

/** `newInstrumentKey` keeps the external ID of a new instrument the same when the form is sent again. */
export function toRequest(form: TransactionForm, newInstrumentKey: string): CreatePortfolioTransaction {
  const symbol = form.instrumentSymbol.trim().toUpperCase();
  const name = form.instrumentName.trim();
  const notes = form.notes.trim();
  return {
    type: form.type,
    currency: "IDR",
    grossAmount: form.grossAmount,
    feeAmount: form.feeAmount || "0",
    taxAmount: form.taxAmount || "0",
    occurredAt: fromJakartaInput(form.occurredAt),
    ...(notes ? { notes } : {}),
    ...(form.goalId ? { goalId: form.goalId } : {}),
    ...(form.recommendationId ? { recommendationId: form.recommendationId } : {}),
    ...(UNIT_TRANSACTION_TYPES.has(form.type) ? { quantity: form.quantity, unitPrice: form.unitPrice } : {}),
    ...(!INSTRUMENT_TRANSACTION_TYPES.has(form.type) ? {} : !form.isNewInstrument ? { instrumentId: form.instrumentId } : {
      instrument: {
        externalId: `manual:${(symbol || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80)}:${newInstrumentKey}`,
        assetClass: form.assetClass,
        ...(symbol ? { symbol } : {}),
        name,
        issuerOrManager: "Dicatat manual",
      },
    }),
  };
}

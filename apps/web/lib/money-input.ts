import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";

/**
 * Between what people type ("2.200.000,50") and what the API takes
 * ("2200000.50"). Amounts stay strings: `Number` would lose digits.
 */

const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+$)/g, ".");

/** "2200000.5" gives "2.200.000,5". */
export function formatMoneyInput(value: string) {
  const [whole = "", fraction] = value.split(".");
  return groupThousands(whole) + (fraction === undefined ? "" : `,${fraction}`);
}

function toAmount(whole: string, fraction: string | undefined, fractionDigits: number): string | null {
  const digits = whole.replace(/^0+(?=\d)/, "") || "0";
  // The API takes at most 18 digits before the point.
  if (digits.length > 18 || (fraction?.length ?? 0) > fractionDigits) return null;
  return fraction ? `${digits}.${fraction}` : digits;
}

/**
 * Reads the field while someone is typing. People type the thousands separators
 * themselves, so a dot never starts the sen; a comma does. Returns `null` for an
 * edit that no amount can hold, such as a third digit after the comma.
 */
export function readTypedMoney(text: string, fractionDigits = MONEY_FRACTION_DIGITS): { value: string; text: string } | null {
  const [whole = "", fraction, ...rest] = text.replace(/[^\d,]/g, "").split(",");
  if (whole === "" && fraction === undefined) return { value: "", text: "" };
  const value = rest.length > 0 ? null : toAmount(whole, fraction, fractionDigits);
  // A comma without digits yet has to stay visible.
  return value === null ? null : { value, text: fraction === "" ? `${formatMoneyInput(value)},` : formatMoneyInput(value) };
}

const PLAIN = /^(\d+)(?:[.,](\d+))?$/;
/** Either thousands or three decimals, depending on who wrote it. */
const AMBIGUOUS = /^[1-9]\d{0,2}[.,]\d{3}$/;
const GROUPED = /^([1-9]\d{0,2}(?:([.,])\d{3})(?:\2\d{3})*)(?:(?!\2)[.,](\d+))?$/;

/**
 * Reads a pasted amount, also as English pages and spreadsheets write it.
 * Returns `null` for anything else: "2,2 juta" must not turn into Rp 2,2. With
 * more than two decimals, "1.523" can mean two things and is not read either.
 */
export function readPastedMoney(text: string, fractionDigits = MONEY_FRACTION_DIGITS): string | null {
  const amount = text.trim().replace(/^(rp|idr)\.?/i, "").replace(/,[-–]+$/, "").replace(/\s/g, "");
  if (fractionDigits > 2 && AMBIGUOUS.test(amount)) return null;
  const plain = PLAIN.exec(amount);
  if (plain && (plain[2]?.length ?? 0) <= fractionDigits && !AMBIGUOUS.test(amount)) return toAmount(plain[1] ?? "", plain[2], fractionDigits);
  const grouped = GROUPED.exec(amount);
  return grouped && toAmount((grouped[1] ?? "").replace(/\D/g, ""), grouped[3], fractionDigits);
}

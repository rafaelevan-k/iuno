import { MoneyAmountSchema } from "@iuno/contracts";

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

function toAmount(whole: string, fraction?: string): string | null {
  const digits = whole.replace(/^0+(?=\d)/, "") || "0";
  const value = fraction ? `${digits}.${fraction}` : digits;
  return MoneyAmountSchema.safeParse(value).success ? value : null;
}

/**
 * Reads the field while someone is typing. People type the thousands separators
 * themselves, so a dot never starts the sen; a comma does. Returns `null` for an
 * edit that no amount can hold, such as a third digit after the comma.
 */
export function readTypedMoney(text: string): { value: string; text: string } | null {
  const [whole = "", fraction, ...rest] = text.replace(/[^\d,]/g, "").split(",");
  if (whole === "" && fraction === undefined) return { value: "", text: "" };
  const value = rest.length > 0 ? null : toAmount(whole, fraction);
  // A comma without digits yet has to stay visible.
  return value === null ? null : { value, text: fraction === "" ? `${formatMoneyInput(value)},` : formatMoneyInput(value) };
}

const PLAIN = /^(\d+)(?:[.,](\d{1,2}))?$/;
const GROUPED = /^([1-9]\d{0,2}(?:([.,])\d{3})(?:\2\d{3})*)(?:(?!\2)[.,](\d{1,2}))?$/;

/**
 * Reads a pasted amount, also as English pages and spreadsheets write it.
 * Returns `null` for anything else: "2,2 juta" must not turn into Rp 2,2.
 */
export function readPastedMoney(text: string): string | null {
  const amount = text.trim().replace(/^(rp|idr)\.?/i, "").replace(/,[-–]+$/, "").replace(/\s/g, "");
  const plain = PLAIN.exec(amount);
  if (plain) return toAmount(plain[1] ?? "", plain[2]);
  const grouped = GROUPED.exec(amount);
  return grouped && toAmount((grouped[1] ?? "").replace(/\D/g, ""), grouped[3]);
}

import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";

const dayFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" });

/** A calendar date in words, such as "23 Desember 2026". */
export const describeDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

/** Every digit of a number, such as "1.523,4567". */
export function describeNumber(value: string): string {
  const [whole = "0", fraction] = formatDecimal(parseDecimal(value, UNIT_PRICE_FRACTION_DIGITS), UNIT_PRICE_FRACTION_DIGITS).split(".");
  return `${whole.replace(/\B(?=(\d{3})+$)/g, ".")}${fraction === undefined ? "" : `,${fraction}`}`;
}

/** Every digit of a price or an amount, such as "Rp1.523,4567". */
export const describePrice = (price: string): string => `Rp${describeNumber(price)}`;

/** "A", "A dan B", or "A, B, dan C". */
export const listInWords = (items: readonly string[]): string => items.length < 3
  ? items.join(" dan ")
  : `${items.slice(0, -1).join(", ")}, dan ${items.at(-1)}`;

import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";

const dayFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" });

/** A calendar date in words, such as "23 Desember 2026". */
export const describeDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

/** Every digit of a unit price, such as "Rp1.523,4567". */
export function describePrice(price: string): string {
  const [whole = "0", fraction] = formatDecimal(parseDecimal(price, UNIT_PRICE_FRACTION_DIGITS), UNIT_PRICE_FRACTION_DIGITS).split(".");
  return `Rp${whole.replace(/\B(?=(\d{3})+$)/g, ".")}${fraction === undefined ? "" : `,${fraction}`}`;
}

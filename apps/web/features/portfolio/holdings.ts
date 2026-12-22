import type { PortfolioHolding } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { formatDate } from "@/lib/format";

const minor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);

function byAmount(amountOf: (holding: PortfolioHolding) => string, direction: 1 | -1) {
  return (left: PortfolioHolding, right: PortfolioHolding) => {
    const [a, b] = [minor(amountOf(left)), minor(amountOf(right))];
    return a === b ? byName(left, right) : a < b ? -direction : direction;
  };
}
const byName = (left: PortfolioHolding, right: PortfolioHolding) => left.instrument.name.localeCompare(right.instrument.name, "id-ID", { numeric: true });

/** Amounts are decimal strings: as text, "9" would come after "10". */
export const HOLDING_ORDERS = {
  "value-desc": { label: "Nilai terbesar", compare: byAmount(({ currentValue }) => currentValue, -1) },
  "value-asc": { label: "Nilai terkecil", compare: byAmount(({ currentValue }) => currentValue, 1) },
  "gain-desc": { label: "Laba terbesar", compare: byAmount(({ unrealizedPnl }) => unrealizedPnl, -1) },
  "gain-asc": { label: "Rugi terbesar", compare: byAmount(({ unrealizedPnl }) => unrealizedPnl, 1) },
  name: { label: "Nama A–Z", compare: byName },
} as const;

export type HoldingOrder = keyof typeof HOLDING_ORDERS;

const PRICE_NOTES = { valid: "harga", warning: "harga perlu dicek,", stale: "harga kedaluwarsa,", unavailable: "harga transaksi" } as const;

/** The API does not judge the age of a price yet, so a valid one gets its date, not "terkini". */
export const priceNote = ({ priceQuality, priceAsOf }: PortfolioHolding) => `${PRICE_NOTES[priceQuality]} ${formatDate(priceAsOf) ?? "tanpa tanggal"}`;

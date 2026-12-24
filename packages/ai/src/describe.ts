import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import type { RecommendationFact } from "@iuno/contracts";

/** The units of stored facts, and three for what is known without being stored as one. */
export type DescribedUnit = RecommendationFact["unit"] | "date" | "units" | "lots";

/** As many as any value has: prices have 8, metrics 4. */
const FRACTION_DIGITS = 8;
const SCALE = 10n ** BigInt(FRACTION_DIGITS);

const dayFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" });

/** Such as "1.523,4567", without zeros at the end and rounded half away from zero to `digits`. */
function describeNumber(value: string, digits = FRACTION_DIGITS): string {
  const scaled = parseDecimal(value, FRACTION_DIGITS);
  const step = SCALE / 10n ** BigInt(digits);
  const size = (scaled < 0n ? -scaled : scaled) + step / 2n;
  const [whole = "0", fraction] = formatDecimal(size - size % step, FRACTION_DIGITS).split(".");
  const written = `${whole.replace(/\B(?=(\d{3})+$)/g, ".")}${fraction === undefined ? "" : `,${fraction}`}`;
  return scaled < 0n && /[1-9]/.test(written) ? `-${written}` : written;
}

/**
 * How a value is written in a sentence. A model copies this instead of the
 * value, so it never has to round or to translate a number itself.
 */
export function describeValue(value: string, unit: DescribedUnit): string {
  switch (unit) {
    case "idr": return `${value.startsWith("-") ? "-" : ""}Rp${describeNumber(value.replace(/^-/, ""))}`;
    case "percent": return `${describeNumber(value, 2)}%`;
    case "percent_per_year": return `${describeNumber(value, 2)}% per tahun`;
    case "percentage_points": return `${describeNumber(value, 2)} poin persen`;
    case "years": return `${describeNumber(value, 2)} tahun`;
    case "times": return `${describeNumber(value, 2)} kali`;
    case "months": return Number(value) > 0 && Number(value) % 12 === 0 ? `${Number(value) / 12} tahun` : `${describeNumber(value)} bulan`;
    case "units": return `${describeNumber(value)} unit`;
    case "lots": return `${describeNumber(value)} lot`;
    case "date": return dayFormat.format(new Date(`${value}T00:00:00Z`));
    case "level": return `tingkat ${value} dari 7`;
    case null: return `${describeNumber(value, 1)} dari 100`;
  }
}

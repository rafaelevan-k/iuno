import { ScenarioParametersSchema, type ScenarioOptions, type ScenarioParameters } from "@iuno/contracts";
import { listNames } from "@/features/explore/labels";
import { formatNumber, formatPercent, formatPercentPoints, signOf } from "@/lib/format";

/** What is typed for a scenario of one's own. */
export type ScenarioForm = Record<keyof ScenarioParameters, string>;
type Limits = ScenarioOptions["limits"];

export const NO_CHANGE = ScenarioParametersSchema.parse({});

export const toForm = (parameters: ScenarioParameters): ScenarioForm => ({
  rateChange: parameters.rateChange.replace(".", ","),
  marketDropPercent: parameters.marketDropPercent.replace(".", ","),
  incomeDropPercent: parameters.incomeDropPercent.replace(".", ","),
  incomeDropMonths: String(parameters.incomeDropMonths),
  contributionChangePercent: parameters.contributionChangePercent.replace(".", ","),
});

/** Accepts a comma, a plus, and the minus signs that a phone writes. */
const clean = (text: string) => text.trim().replace(/^[−–]/, "-").replace(/^\+/, "").replace(",", ".");

const range = ({ minimum, maximum }: Limits[keyof Limits]) => `dari ${formatNumber(String(minimum))} sampai ${formatNumber(String(maximum))}`;

/** The request for the API, or `null` with a message at each field that cannot be used. An empty percentage changes nothing. */
export function readForm(form: ScenarioForm, limits: Limits) {
  const errors: Partial<Record<keyof ScenarioForm, string>> = {};
  const percent = (name: Exclude<keyof ScenarioForm, "incomeDropMonths">) => {
    const parsed = ScenarioParametersSchema.shape[name].safeParse(clean(form[name]) || "0");
    if (!parsed.success) errors[name] = `Isi angka ${range(limits[name])}, paling banyak 2 angka di belakang koma.`;
    // "-0" and "0,00" are the same as nothing.
    return parsed.success && signOf(parsed.data) !== 0 ? parsed.data : "0";
  };
  const months = ScenarioParametersSchema.shape.incomeDropMonths.safeParse(/^\d+$/.test(form.incomeDropMonths.trim()) ? Number(form.incomeDropMonths) : null);
  if (!months.success) errors.incomeDropMonths = `Isi jumlah bulan ${range(limits.incomeDropMonths)}.`;
  const parameters: ScenarioParameters = {
    rateChange: percent("rateChange"),
    marketDropPercent: percent("marketDropPercent"),
    incomeDropPercent: percent("incomeDropPercent"),
    incomeDropMonths: months.data ?? NO_CHANGE.incomeDropMonths,
    contributionChangePercent: percent("contributionChangePercent"),
  };
  return { errors, parameters: Object.keys(errors).length > 0 ? null : parameters };
}

const withoutSign = (value: string) => value.replace(/^-/, "");

/** "Harga saham turun 30% dan suku bunga naik 1 poin persentase", or `null` when nothing changes. */
export function describeChange({ rateChange, marketDropPercent, incomeDropPercent, incomeDropMonths, contributionChangePercent }: ScenarioParameters): string | null {
  const changes: string[] = [];
  const contribution = signOf(contributionChangePercent);
  if (signOf(marketDropPercent) > 0) changes.push(`harga saham turun ${formatPercent(marketDropPercent)}`);
  if (signOf(rateChange) !== 0) changes.push(`suku bunga ${signOf(rateChange) > 0 ? "naik" : "turun"} ${formatPercentPoints(withoutSign(rateChange))}`);
  if (signOf(incomeDropPercent) > 0) changes.push(`${Number(incomeDropPercent) === 100 ? "tidak ada pemasukan" : `pemasukan turun ${formatPercent(incomeDropPercent)}`} selama ${incomeDropMonths} bulan`);
  if (contribution !== 0) changes.push(Number(contributionChangePercent) === -100 ? "investasi bulanan berhenti" : `budget investasi ${contribution > 0 ? "naik" : "turun"} ${formatPercent(withoutSign(contributionChangePercent))}`);
  if (changes.length === 0) return null;
  const text = listNames(changes);
  return `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

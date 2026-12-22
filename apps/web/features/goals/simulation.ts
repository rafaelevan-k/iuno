import { GoalProjectionRequestSchema, MoneyAmountSchema } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { addMonths, MAX_PROJECTION_MONTHS } from "@iuno/domain/goals";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import type { ProjectionInput } from "@/lib/api/goals";

/** What is typed in the simulation. An empty contribution means: whatever the target requires. */
export type SimulationForm = { contribution: string; date: string; annualReturn: string };

export const SLIDER_STEPS = 100;
const SMALLEST_STEP = BigInt(1_000);

/** A round amount in whole Rupiah, so that the slider reaches at least twice `contribution`. */
export function sliderStep(contribution: string): bigint {
  const minorPerRupiah = BigInt(10) ** BigInt(MONEY_FRACTION_DIGITS);
  const furthest = BigInt(2) * parseDecimal(contribution, MONEY_FRACTION_DIGITS);
  let step = SMALLEST_STEP;
  // 1, 2, 5, 10, 20, 50, …
  for (let turn = 0; step * BigInt(SLIDER_STEPS) * minorPerRupiah < furthest; turn += 1) {
    step = turn % 3 === 1 ? (step * BigInt(5)) / BigInt(2) : step * BigInt(2);
  }
  return step;
}

/** The request for the API, or `null` with a message at each field that cannot be used. */
export function readSimulation({ contribution, date, annualReturn }: SimulationForm, today: string) {
  const errors: Partial<Record<keyof SimulationForm, string>> = {};
  if (contribution !== "" && !MoneyAmountSchema.safeParse(contribution).success) errors.contribution = "Isi nominal Rupiah, atau kosongkan.";
  // Without a date there is nothing to calculate yet, which is not a mistake.
  if (date !== "" && date <= today) errors.date = "Tanggal target harus setelah hari ini.";
  else if (date > addMonths(today, MAX_PROJECTION_MONTHS)) errors.date = "Tanggal target paling lama 100 tahun dari sekarang.";
  const percent = GoalProjectionRequestSchema.shape.annualReturnPercent.safeParse(annualReturn.trim().replace(",", ".") || "0");
  if (!percent.success) errors.annualReturn = "Isi persentase dari 0 sampai 20, misalnya 4,5.";

  const input: ProjectionInput | null = date === "" || !percent.success || Object.keys(errors).length > 0
    ? null
    : { targetDate: date, annualReturnPercent: percent.data, ...(contribution === "" ? {} : { monthlyContribution: contribution }) };
  return { errors, input };
}

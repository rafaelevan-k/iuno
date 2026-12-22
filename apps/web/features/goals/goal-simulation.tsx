"use client";

import type { Goal, GoalProjection } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { addMonths, MAX_PROJECTION_MONTHS, wholeMonthsUntil } from "@iuno/domain/goals";
import { useEffect, useId, useState } from "react";
import { Figure } from "@/components/data/figure";
import { Money, Percent } from "@/components/data/values";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Slider } from "@/components/ui/slider";
import { describeApiError } from "@/lib/api/errors";
import { formatDate, formatMoney, NO_VALUE, signOf, todayInJakarta } from "@/lib/format";
import { useGoalProjection } from "@/lib/queries/goals";
import { GoalWarnings } from "./goal-warnings";
import { readSimulation, SLIDER_STEPS, sliderStep, type SimulationForm } from "./simulation";

/** Long enough that moving a slider asks the API once, not at every step. */
const PAUSE_MS = 300;
const SHORTEST_SLIDER_MONTHS = 60;

/** The last value, once it has not changed for a moment. */
function useSettled<Value>(value: Value): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setSettled(value), PAUSE_MS);
    return () => window.clearTimeout(timeout);
  }, [value]);
  return settled;
}

/** Shows what another contribution or date would lead to, next to the plan as it is. Stores nothing. */
export function GoalSimulation({ goal }: { goal: Goal }) {
  const today = todayInJakarta();
  const { overdue, monthsRemaining, requiredMonthlyContribution } = goal.plan;
  const [form, setForm] = useState<SimulationForm>({
    contribution: requiredMonthlyContribution ?? "",
    date: overdue || goal.targetDate <= today ? "" : goal.targetDate,
    annualReturn: "0",
  });
  const settled = useSettled(form);
  const { errors } = readSimulation(form, today);
  const { input } = readSimulation(settled, today);

  // A plan with a date that has passed cannot be calculated.
  const current = useGoalProjection(goal, overdue ? null : {});
  const simulated = useGoalProjection(goal, input);
  const result = input === null ? undefined : simulated.data;
  const failed = [current, simulated].filter(({ isError }) => isError);
  const change = (part: Partial<SimulationForm>) => setForm((before) => ({ ...before, ...part }));

  const step = sliderStep(signOf(requiredMonthlyContribution) > 0 ? requiredMonthlyContribution ?? "0" : goal.targetAmount);
  const months = form.date > today ? wholeMonthsUntil(today, form.date) : 1;
  const longest = Math.min(MAX_PROJECTION_MONTHS, Math.max(SHORTEST_SLIDER_MONTHS, monthsRemaining * 2));
  /** Keeps the day of the month that the goal has. */
  const dateIn = (count: number) => overdue || monthsRemaining === 0 ? addMonths(today, count) : addMonths(goal.targetDate, count - monthsRemaining);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Simulasi {goal.name}</DialogTitle>
        <DialogDescription>Ubah kontribusi atau tanggalnya untuk melihat dampaknya. Tujuanmu tidak berubah.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-5 md:grid-cols-2">
        <Field optional label="Kontribusi per bulan" hint="Kosongkan untuk memakai kontribusi yang dibutuhkan." error={errors.contribution}>
          {(props) => <>
            <MoneyInput {...props} value={form.contribution} onChange={(contribution) => change({ contribution })} />
            <Slider
              aria-label="Geser kontribusi per bulan"
              min={0}
              max={SLIDER_STEPS}
              value={positionOf(form.contribution, step)}
              aria-valuetext={formatMoney(form.contribution) ?? "Kosong"}
              onChange={(event) => change({ contribution: String(BigInt(event.target.value) * step) })}
            />
          </>}
        </Field>
        <Field label="Tanggal target" hint="Kapan uangnya akan dipakai." error={errors.date}>
          {(props) => <>
            <Input {...props} type="date" min={today} value={form.date} onChange={(event) => change({ date: event.target.value })} />
            <Slider
              aria-label="Geser tanggal target"
              min={1}
              max={longest}
              value={Math.min(longest, Math.max(1, months))}
              aria-valuetext={form.date === "" ? "Belum dipilih" : `${months} bulan lagi, ${formatDate(form.date)}`}
              onChange={(event) => change({ date: dateIn(Number(event.target.value)) })}
            />
          </>}
        </Field>
        <Field label="Asumsi hasil investasi per tahun" hint="0% berarti hanya menghitung setoranmu. Paling tinggi 20%." error={errors.annualReturn} className="md:col-span-2 md:grid-cols-[minmax(0,1fr)_9rem] md:items-start md:gap-8">
          {(props) => (
            <div className="relative">
              <Input {...props} inputMode="decimal" autoComplete="off" className="pr-9 text-right tabular-nums" value={form.annualReturn} onChange={(event) => change({ annualReturn: event.target.value })} />
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">%</span>
            </div>
          )}
        </Field>
      </div>

      {failed[0] && (
        <div role="alert" className="grid justify-items-start gap-3 rounded-md border border-negative/30 bg-negative/5 px-4 py-3 text-sm leading-relaxed">
          Simulasi belum dapat dihitung. {describeApiError(failed[0].error)}
          <Button variant="secondary" disabled={failed.some(({ isFetching }) => isFetching)} onClick={() => { for (const query of failed) void query.refetch(); }}>Coba lagi</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Outcome title="Sekarang" projection={current.data} busy={current.isFetching} empty={overdue ? "Tanggalnya sudah lewat, jadi rencananya tidak bisa dihitung." : null} />
        <Outcome title="Simulasi" highlighted projection={result} busy={simulated.isFetching} empty={input === null ? form.date === "" ? "Pilih tanggal target untuk memulai." : "Perbaiki isiannya untuk melihat hasilnya." : null} />
      </div>
      <p role="status" className="m-0 text-sm leading-relaxed">{result && summarize(result)}</p>
      <GoalWarnings warnings={result?.warnings ?? []} />
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">Hitungannya memakai setoran sama besar di akhir tiap bulan, dengan hasil yang dimajemukkan tiap bulan. Biaya, pajak, dan naik turun harga tidak dihitung. Asumsi hasil bukan janji hasil.</p>
      <DialogFooter><DialogClose asChild><Button variant="secondary">Selesai</Button></DialogClose></DialogFooter>
    </>
  );
}

function positionOf(contribution: string, step: bigint): number {
  if (signOf(contribution) <= 0) return 0;
  const rupiah = parseDecimal(contribution, 2) / BigInt(100);
  const position = rupiah / step;
  return position > BigInt(SLIDER_STEPS) ? SLIDER_STEPS : Number(position);
}

function summarize({ monthlyContribution, targetDate, reachesTarget, estimatedCompletionDate, shortfallAmount, requiredMonthlyContribution }: GoalProjection) {
  const contribution = `Dengan ${formatMoney(monthlyContribution)} per bulan`;
  if (reachesTarget) return `${contribution}, target ini tercapai sekitar ${formatDate(estimatedCompletionDate)}.`;
  const later = estimatedCompletionDate === null ? "tidak akan tercapai dalam 100 tahun" : `baru tercapai sekitar ${formatDate(estimatedCompletionDate)}`;
  return `${contribution}, target ini kurang ${formatMoney(shortfallAmount)} pada ${formatDate(targetDate)} dan ${later}. Supaya tepat waktu, kontribusinya perlu ${formatMoney(requiredMonthlyContribution)} per bulan.`;
}

function Outcome({ title, highlighted = false, projection, busy, empty }: { title: string; highlighted?: boolean; projection: GoalProjection | undefined; busy: boolean; empty: string | null }) {
  const id = useId();
  return (
    <section aria-labelledby={id} aria-busy={busy} className={highlighted ? `${PANEL} border-iuno-blue/35 bg-iuno-blue/5` : `${PANEL} border-border`}>
      <h3 id={id} className="m-0 text-sm font-strong">{title}</h3>
      {empty !== null ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">{empty}</p> : (
        <dl className="m-0 grid gap-3">
          <Figure term="Kontribusi per bulan" className={VALUE}><Money value={projection?.monthlyContribution} /></Figure>
          <Figure term="Tanggal target" className={VALUE}>{formatDate(projection?.targetDate) ?? NO_VALUE}</Figure>
          <Figure term="Terkumpul saat itu" className={VALUE}><Money value={projection?.projectedAmount} /></Figure>
          <Figure term="Kekurangan" className={signOf(projection?.shortfallAmount) > 0 ? `${VALUE} text-warning` : VALUE}><Money value={projection?.shortfallAmount} /></Figure>
          <Figure term="Asumsi hasil per tahun" className={VALUE}><Percent value={projection?.assumptions.annualReturnPercent} /></Figure>
        </dl>
      )}
    </section>
  );
}

const PANEL = "grid min-w-0 content-start gap-4 rounded-lg border p-3 transition-opacity aria-busy:opacity-60 sm:p-4";
const VALUE = "text-sm sm:text-base";

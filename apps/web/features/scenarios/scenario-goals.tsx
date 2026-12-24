import type { ScenarioResult } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { Money, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { formatDate, formatMoney, signOf } from "@/lib/format";
import { BeforeAfter, type Comparison } from "./before-after";

type ScenarioGoal = ScenarioResult["goals"][number];
type Verdict = { text: string; isBad: boolean };

function judge({ before, after, targetDate }: ScenarioGoal): Verdict {
  const date = formatDate(targetDate);
  if (before.requiredMonthlyContribution === null && after.requiredMonthlyContribution === null) return { text: `Tanggal targetnya sudah lewat pada ${date}. Pilih tanggal baru di halaman Tujuan supaya rencananya bisa dihitung.`, isBad: true };
  if (after.reachesTarget === null) return { text: "Isi kondisi keuanganmu untuk melihat apakah target ini tercapai tepat waktu.", isBad: false };
  const shortfall = formatMoney(after.shortfallAmount);
  if (after.reachesTarget) return { text: before.reachesTarget === false ? `Jadi tercapai pada ${date}.` : `Tetap tercapai pada ${date}.`, isBad: false };
  return { text: before.reachesTarget ? `Tidak lagi tercapai pada ${date}. Kurang ${shortfall}.` : `Tidak tercapai pada ${date}, dengan atau tanpa skenario ini. Kurangnya ${shortfall}.`, isBad: true };
}

function GoalOutcome({ goal }: { goal: ScenarioGoal }) {
  const id = useId();
  const { name, targetAmount, before, after } = goal;
  const { text, isBad } = judge(goal);
  const rows: (Comparison | false)[] = [
    { label: "Terkumpul", note: "Menurut harga beli", before: <><Money value={before.fundedAmount} /> (<Percent value={before.fundedPercent} />)</>, after: <><Money value={after.fundedAmount} /> (<Percent value={after.fundedPercent} />)</> },
    after.requiredMonthlyContribution !== null && { label: "Kontribusi yang dibutuhkan per bulan", before: <Money value={before.requiredMonthlyContribution} />, after: <Money value={after.requiredMonthlyContribution} /> },
    after.projectedAmount !== null && { label: "Terkumpul pada tanggal target", before: <Money value={before.projectedAmount} />, after: <Money value={after.projectedAmount} /> },
    (signOf(before.shortfallAmount) > 0 || signOf(after.shortfallAmount) > 0) && { label: "Kekurangan", before: <Money value={before.shortfallAmount} />, after: <Money value={after.shortfallAmount} /> },
  ];
  return (
    <article aria-labelledby={id} className="grid min-w-0 content-start gap-4 rounded-xl border border-border bg-panel p-4 xs:p-5">
      <div className="grid gap-1">
        <h3 id={id} className="m-0 text-base font-strong wrap-anywhere">{name}</h3>
        <p className="m-0 text-xs text-muted-foreground">Target <Money value={targetAmount} /></p>
      </div>
      <p className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name={isBad ? "alert" : after.reachesTarget ? "check" : "info"} className={`mt-0.5 size-4 shrink-0 ${isBad ? "text-warning" : after.reachesTarget ? "text-positive" : "text-iuno-blue-soft"}`} />{text}</p>
      <BeforeAfter label={`Dampak ke ${name}`} rows={rows.filter((row) => row !== false)} />
    </article>
  );
}

export function ScenarioGoals({ goals }: { goals: readonly ScenarioGoal[] }) {
  return (
    <section aria-labelledby="scenario-goals" className="grid min-w-0 gap-4">
      <h2 id="scenario-goals" className="m-0 font-display text-2xl font-normal tracking-title">Tujuan</h2>
      {goals.length === 0
        ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada tujuan yang aktif untuk dibandingkan. <Link href="/goals" className="text-iuno-blue-soft underline underline-offset-4">Buka Tujuan</Link></p>
        : goals.map((goal) => <GoalOutcome key={goal.id} goal={goal} />)}
    </section>
  );
}

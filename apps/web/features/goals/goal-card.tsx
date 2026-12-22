import { AssetClassSchema, type Goal } from "@iuno/contracts";
import { useId } from "react";
import { Figure } from "@/components/data/figure";
import { Money, Percent } from "@/components/data/values";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDate, formatPercent } from "@/lib/format";
import { GoalWarnings } from "./goal-warnings";
import { PRIORITIES, STATUS_LABELS } from "./labels";

function timeLeft({ monthsRemaining, overdue }: Goal["plan"]) {
  if (overdue) return "Sudah lewat";
  return monthsRemaining === 0 ? "Kurang dari sebulan lagi" : `${monthsRemaining} bulan lagi`;
}

function contributionNote({ progress, plan }: Goal) {
  if (progress.reached) return "Targetnya sudah terkumpul";
  if (plan.overdue) return "Pilih tanggal baru untuk menghitungnya";
  return `Per bulan, dengan asumsi hasil investasi ${formatPercent(plan.assumptions.annualReturnPercent)}`;
}

/** A goal with its progress, plan, and warnings from the API. */
export function GoalCard({ goal, action, footer }: { goal: Goal; action?: React.ReactNode; footer?: React.ReactNode }) {
  const id = useId();
  const { plan, progress, status, warnings } = goal;
  const isOpen = status === "active" || status === "paused";
  return (
    <article aria-labelledby={id} className="grid content-start min-w-0 gap-5 rounded-xl border border-border bg-panel p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          <h3 id={id} className="m-0 text-lg font-strong wrap-anywhere">{goal.name}</h3>
          <p className="m-0 flex flex-wrap gap-2">
            <Badge variant="neutral">Prioritas {PRIORITIES[goal.priority]}</Badge>
            {status !== "active" && <Badge variant={status === "completed" ? "positive" : "warning"}>{STATUS_LABELS[status]}</Badge>}
            {isOpen && progress.reached && <Badge variant="positive">Tercapai</Badge>}
            {isOpen && plan.overdue && <Badge variant="negative">Terlambat</Badge>}
          </p>
        </div>
        {action}
      </div>
      <div className="grid gap-2">
        <p className="m-0 flex items-baseline justify-between gap-4 text-sm"><span id={`${id}-progress`}><Money value={progress.fundedAmount} className="font-strong" /> terkumpul</span><Percent value={progress.percent} /></p>
        {/* A percentage can exceed 100; a bar cannot. */}
        <Progress aria-labelledby={`${id}-progress`} value={Math.min(100, Number(progress.percent))} />
      </div>
      <dl className="m-0 grid gap-5 sm:grid-cols-2">
        <Figure term="Target"><Money value={goal.targetAmount} /></Figure>
        <Figure term="Tanggal target" note={timeLeft(plan)}><time dateTime={goal.targetDate}>{formatDate(goal.targetDate)}</time></Figure>
        <Figure term="Kontribusi yang dibutuhkan" note={contributionNote(goal)}>
          <Money value={plan.requiredMonthlyContribution} />
        </Figure>
        <Figure term="Kebutuhan likuiditas"><Money value={goal.liquidityNeed} /></Figure>
      </dl>
      <div className="grid gap-2">
        <h4 className="m-0 text-xs font-normal text-muted-foreground">Target alokasi</h4>
        <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
          {AssetClassSchema.options.filter((assetClass) => goal.targetAllocation[assetClass] !== undefined).map((assetClass) => (
            <li key={assetClass} className="flex justify-between gap-4">{ASSET_CLASS_LABELS[assetClass]} <Percent value={goal.targetAllocation[assetClass]} /></li>
          ))}
        </ul>
      </div>
      <GoalWarnings warnings={warnings} />
      {footer && <div className="flex flex-wrap gap-2 border-t border-border pt-5">{footer}</div>}
    </article>
  );
}

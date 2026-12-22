import { AssetClassSchema, type Goal } from "@iuno/contracts";
import { useId } from "react";
import { Figure } from "@/components/data/figure";
import { Money, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDate, formatPercent } from "@/lib/format";
import { PRIORITIES } from "./priorities";

const STATUS_LABELS: Record<Exclude<Goal["status"], "active">, string> = { paused: "Dijeda", completed: "Selesai", archived: "Diarsipkan" };

function timeLeft({ monthsRemaining, overdue }: Goal["plan"]) {
  if (overdue) return "Sudah lewat";
  return monthsRemaining === 0 ? "Kurang dari sebulan lagi" : `${monthsRemaining} bulan lagi`;
}

/** A goal with the plan and the warnings from the API. */
export function GoalCard({ goal, action }: { goal: Goal; action?: React.ReactNode }) {
  const id = useId();
  const { plan, warnings } = goal;
  return (
    <article aria-labelledby={id} className="grid min-w-0 gap-5 rounded-xl border border-border bg-panel p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          <h3 id={id} className="m-0 text-lg font-strong wrap-anywhere">{goal.name}</h3>
          <p className="m-0 flex flex-wrap gap-2"><Badge variant="neutral">Prioritas {PRIORITIES[goal.priority]}</Badge>{goal.status !== "active" && <Badge variant="warning">{STATUS_LABELS[goal.status]}</Badge>}</p>
        </div>
        {action}
      </div>
      <dl className="m-0 grid gap-5 sm:grid-cols-2">
        <Figure term="Target"><Money value={goal.targetAmount} /></Figure>
        <Figure term="Tanggal target" note={timeLeft(plan)}><time dateTime={goal.targetDate}>{formatDate(goal.targetDate)}</time></Figure>
        <Figure term="Kontribusi yang dibutuhkan" note={plan.overdue ? "Pilih tanggal baru untuk menghitungnya" : `Per bulan, dengan asumsi hasil investasi ${formatPercent(plan.assumptions.annualReturnPercent)}`}>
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
      {warnings.length > 0 && (
        <div className="flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />
          <ul aria-label="Yang perlu diperiksa" className="m-0 grid list-none gap-1.5 p-0">{warnings.map(({ code, assetClass, message }) => <li key={`${code}-${assetClass}`}>{message}</li>)}</ul>
        </div>
      )}
    </article>
  );
}

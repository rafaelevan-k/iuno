import { AssetClassSchema, type Goal } from "@iuno/contracts";
import { useId } from "react";
import { Figure } from "@/components/data/figure";
import { MoonProgress } from "@/components/data/moon";
import { Money, Percent } from "@/components/data/values";
import { Term } from "@/components/term";
import { Badge } from "@/components/ui/badge";
import { AllocationBar } from "@/features/portfolio/allocation-comparison";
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
    <article aria-labelledby={id} className="@container grid min-w-0 rounded-xl bg-card shadow-lit">
      <div className="grid content-start gap-x-14 gap-y-6 p-5 sm:p-6 @3xl:grid-cols-2 @3xl:p-8">
        <div className="flex items-start gap-4 sm:gap-6 @3xl:col-span-2">
          {/* More than all of it is still a full moon. */}
          <MoonProgress aria-labelledby={`${id}-progress`} share={Number(progress.percent) / 100} className="m-1 size-14 sm:size-20" />
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex items-start justify-between gap-4">
              <h3 id={id} className="m-0 pt-1.5 text-section font-strong tracking-title wrap-anywhere">{goal.name}</h3>
              {action}
            </div>
            <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground"><Percent value={progress.percent} className="font-strong text-foreground" /><span id={`${id}-progress`}><Money value={progress.fundedAmount} /> terkumpul</span></p>
            <p className="m-0 mt-1.5 flex flex-wrap gap-2">
              <Badge variant="neutral">Prioritas {PRIORITIES[goal.priority]}</Badge>
              {status !== "active" && <Badge variant={status === "completed" ? "positive" : "warning"}>{STATUS_LABELS[status]}</Badge>}
              {isOpen && progress.reached && <Badge variant="positive">Tercapai</Badge>}
              {isOpen && plan.overdue && <Badge variant="negative">Terlambat</Badge>}
            </p>
          </div>
        </div>
        <dl className="m-0 grid content-start gap-5 xs:grid-cols-2">
          <Figure term="Kontribusi yang dibutuhkan" explains="required-contribution" note={contributionNote(goal)}>
            <Money value={plan.requiredMonthlyContribution} />
          </Figure>
          <Figure term="Target"><Money value={goal.targetAmount} /></Figure>
          <Figure term="Tanggal target" note={timeLeft(plan)}><time dateTime={goal.targetDate}>{formatDate(goal.targetDate)}</time></Figure>
          <Figure term="Kebutuhan likuiditas" explains="liquidity-need"><Money value={goal.liquidityNeed} /></Figure>
        </dl>
        <div className="grid content-start gap-3">
          <h4 className="m-0 text-xs font-normal text-muted-foreground"><Term id="asset-allocation">Target alokasi</Term></h4>
          <ul className="m-0 grid list-none gap-3.5 p-0 text-sm">
            {AssetClassSchema.options.flatMap((assetClass) => {
              const percent = goal.targetAllocation[assetClass];
              return percent === undefined ? [] : [
                <li key={assetClass} className="grid gap-1.5">
                  <span className="flex justify-between gap-4">{ASSET_CLASS_LABELS[assetClass]} <Percent value={percent} className="font-strong" /></span>
                  <AllocationBar percent={percent} />
                </li>,
              ];
            })}
          </ul>
        </div>
        {warnings.length > 0 && <div className="@3xl:col-span-2"><GoalWarnings warnings={warnings} /></div>}
        {footer && <div className="-mb-1 flex flex-wrap gap-2 @3xl:col-span-2">{footer}</div>}
      </div>
    </article>
  );
}

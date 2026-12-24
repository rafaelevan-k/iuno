import Link from "next/link";
import type { Goal } from "@iuno/contracts";
import { Figure } from "@/components/data/figure";
import { Percent } from "@/components/data/values";
import { EmptyState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatDate } from "@/lib/format";
import { useGoals } from "@/lib/queries/goals";
import { Amount } from "./amount";
import { Loading, panel, Section } from "./section";

function GoalFigures({ goal: { name, targetAmount, targetDate, plan, progress }, others }: { goal: Goal; others: number }) {
  return (
    <article className={`${panel} grid content-start gap-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0 min-w-0 text-lg font-strong wrap-anywhere">{name}</h3>
        {progress.reached ? <Badge variant="positive">Tercapai</Badge> : plan.overdue && <Badge variant="negative">Tenggat terlewat</Badge>}
      </div>
      <div className="grid gap-2">
        <p className="m-0 flex items-baseline justify-between gap-4 text-sm"><span id="goal-progress"><Amount value={progress.fundedAmount} className="font-strong" /> terkumpul</span><Percent value={progress.percent} /></p>
        {/* A percentage can exceed 100; a bar cannot. */}
        <Progress aria-labelledby="goal-progress" value={Math.min(100, Number(progress.percent))} />
      </div>
      <dl className="m-0 grid grid-cols-2 gap-5">
        <Figure className="text-base" term="Target"><Amount value={targetAmount} /></Figure>
        <Figure className="text-base" term="Tenggat"><time dateTime={targetDate}>{formatDate(targetDate)}</time></Figure>
        {!progress.reached && plan.requiredMonthlyContribution !== null && <Figure className="text-base" term="Dibutuhkan per bulan"><Amount value={plan.requiredMonthlyContribution} /></Figure>}
      </dl>
      {others > 0 && <p className="m-0 text-sm text-muted-foreground">Ada {others} tujuan aktif lain dengan prioritas setelah ini.</p>}
    </article>
  );
}

/** The API lists the most important one first. */
export function MainGoal() {
  const query = useGoals();
  return (
    <Section id="dashboard-goal" title="Tujuan utama" link={{ href: "/goals", label: "Kelola" }}>
      <Loading query={query} what="Tujuan" className="h-64">
        {(goals) => {
          const [first, ...others] = goals.filter(({ status }) => status === "active");
          return first
            ? <GoalFigures goal={first} others={others.length} />
            : <EmptyState icon="target" title="Belum ada tujuan aktif" description="Tujuan memberi arah untuk nominal, jangka waktu, dan alokasimu." action={<Button asChild variant="secondary"><Link href="/goals">Buat tujuan</Link></Button>} className="rounded-xl border border-border" />;
        }}
      </Loading>
    </Section>
  );
}

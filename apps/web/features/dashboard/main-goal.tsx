import type { Goal } from "@iuno/contracts";
import Link from "next/link";
import { RisingMoon } from "@/components/data/moon";
import { Percent } from "@/components/data/values";
import { ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import { useGoals } from "@/lib/queries/goals";
import { cn } from "@/lib/utils";
import { Amount } from "./amount";
import styles from "./scene.module.css";

const activeGoals = (goals: readonly Goal[] = []) => goals.filter(({ status }) => status === "active");
/** The API lists the most important one first. */
export const mainGoalOf = (goals: readonly Goal[] | undefined) => activeGoals(goals)[0];
/** More than all of it is still a full moon. */
export const shareOf = ({ progress }: Goal) => Math.min(1, Number(progress.percent) / 100);

const MOON = "size-22 xl:size-42";
const muted = "m-0 text-sm text-muted-foreground";

function GoalFigures({ goal: { name, targetAmount, targetDate, plan, progress }, others }: { goal: Goal; others: number }) {
  return (
    <>
      <h3 className="m-0 text-section font-strong tracking-title text-balance wrap-anywhere">{name}</h3>
      <p className="m-0 text-sm"><Percent value={progress.percent} className="font-strong" /> terkumpul</p>
      <p className={muted}><Amount value={progress.fundedAmount} /> dari <Amount value={targetAmount} /></p>
      {progress.reached
        ? <Badge variant="positive" className="mt-1">Tercapai</Badge>
        : plan.overdue
          ? <Badge variant="negative" className="mt-1">Tenggat terlewat, {formatDate(targetDate)}</Badge>
          : <p className={cn(muted, "text-balance")}>{plan.requiredMonthlyContribution !== null && <>Butuh <Amount value={plan.requiredMonthlyContribution} fractionDigits={0} /> per bulan </>}sampai <time dateTime={targetDate}>{formatDate(targetDate)}</time></p>}
      <Link href="/goals" className="inline-flex min-h-touch items-center text-sm font-medium text-foreground underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground">{others > 0 ? `Kelola, ada ${others} tujuan aktif lain` : "Kelola tujuan"}</Link>
    </>
  );
}

/** Line for line what the figures of a goal take. */
function GoalLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Memuat tujuan" className="grid justify-items-start gap-0.5 xl:justify-items-center">
      <span className="text-section font-strong tracking-title"><SkeletonText like="Dana darurat" /></span>
      <span className="text-sm"><SkeletonText like="10,00% terkumpul" /></span>
      <span className="text-sm"><SkeletonText like={"Rp\u00a01.000.000 dari Rp\u00a010.000.000"} /></span>
      <span className="text-sm text-balance"><SkeletonText like={"Butuh Rp\u00a01.000.000 per bulan sampai 31 Des 2030"} /></span>
      <span className="inline-flex min-h-touch items-center text-sm"><SkeletonText like="Kelola tujuan" /></span>
    </div>
  );
}

export function MainGoal() {
  const { data, error, isFetching, refetch } = useGoals();
  const goal = mainGoalOf(data);
  return (
    <section aria-labelledby="dashboard-goal" className={cn(styles.goal, styles.inside, "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 xl:grid-cols-1 xl:justify-items-center xl:gap-y-5 xl:text-center")}>
      {data === undefined && error === null ? <Skeleton className={cn(MOON, "rounded-full bg-crater/60")} /> : <RisingMoon share={goal ? shareOf(goal) : 0} className={MOON} />}
      <div className="grid justify-items-start gap-0.5 xl:justify-items-center">
        <h2 id="dashboard-goal" className="m-0 text-sm font-medium text-muted-foreground">Tujuan utama</h2>
        {error !== null && <ErrorState as="h3" title={`Tujuan belum dapat ${data ? "diperbarui" : "dimuat"}`} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
        {data === undefined
          ? error === null && <GoalLoading />
          : goal
            ? <GoalFigures goal={goal} others={activeGoals(data).length - 1} />
            : <>
              <h3 className="m-0 text-section font-strong tracking-title">Belum ada tujuan aktif</h3>
              <p className={muted}>Bulan ini terisi seiring uang yang kamu kumpulkan untuk satu tujuan.</p>
              <Button asChild variant="secondary" className="mt-3"><Link href="/goals">Buat tujuan</Link></Button>
            </>}
      </div>
    </section>
  );
}

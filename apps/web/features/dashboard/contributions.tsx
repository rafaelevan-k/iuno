import type { PortfolioContributions } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { signOf } from "@/lib/format";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { usePortfolioContributions } from "@/lib/queries/portfolio";
import { cn } from "@/lib/utils";
import { Amount } from "./amount";
import { Loading, panel, Section } from "./section";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const nameOf = (month: string) => MONTH.format(new Date(`${month}-01T00:00:00Z`));

/** Null without a budget. */
function compareWithBudget(deposits: string, budget: string | undefined) {
  if (budget === undefined || signOf(budget) <= 0) return null;
  const [part, whole] = [deposits, budget].map((amount) => parseDecimal(amount, MONEY_FRACTION_DIGITS)) as [bigint, bigint];
  return { percent: part > whole ? 100 : Number((part * BigInt(100)) / whole), isOver: part > whole };
}

function describeStreak(streak: number, hasCurrent: boolean) {
  if (streak === 0) return "Belum ada setoran bulan ini maupun bulan lalu.";
  if (streak === 1) return hasCurrent ? "Bulan ini ada setoran." : "Bulan lalu ada setoran, bulan ini belum.";
  return `${streak} bulan berturut-turut ada setoran${hasCurrent ? "" : " sampai bulan lalu"}.`;
}

/** A full moon for every month with a deposit. */
function Months({ months, firstMonth }: Pick<PortfolioContributions, "months" | "firstMonth">) {
  return (
    <ul aria-label={`Setoran ${months.length} bulan terakhir`} className="m-0 grid list-none grid-cols-12 gap-2 p-0">
      {months.map(({ month, deposits }) => {
        const deposited = signOf(deposits) > 0;
        const before = firstMonth === null || month < firstMonth;
        return (
          <li key={month} title={nameOf(month)} className="grid place-items-center">
            <span aria-hidden="true" className={cn("size-4 rounded-full border xs:size-5", deposited ? "border-iuno-blue-soft bg-iuno-blue-soft" : before ? "border-dashed border-iuno-blue-soft/25" : "border-iuno-blue-soft/60")} />
            <span className="sr-only">{nameOf(month)}: {deposited ? <Amount value={deposits} /> : before ? "sebelum setoran pertama" : "tidak ada setoran"}</span>
          </li>
        );
      })}
    </ul>
  );
}

function ContributionFigures({ contributions: { months, firstMonth, streak } }: { contributions: PortfolioContributions }) {
  // Without a budget there is nothing to compare with, and the deposits still count.
  const baseline = useFinancialBaseline();
  const budget = baseline.data?.investableBudget;
  const deposits = months.at(-1)?.deposits ?? "0";
  const share = compareWithBudget(deposits, budget);
  return (
    <article className={`${panel} grid content-start gap-5`}>
      <div className="grid gap-2">
        <h3 className="m-0 text-sm font-normal text-muted-foreground">Disetor bulan ini</h3>
        <p id="contribution-progress" className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground"><Amount value={deposits} className="font-display text-[28px] leading-tight font-normal text-foreground" />{share !== null && <span>dari budget <Amount value={budget} /></span>}</p>
        {share !== null && <Progress aria-labelledby="contribution-progress" value={share.percent} />}
        {baseline.data === null && <p className="m-0 text-sm leading-relaxed text-muted-foreground">Isi budget bulananmu di <Link href="/settings/finances" className="text-iuno-blue-soft underline underline-offset-4">Kondisi keuangan</Link> untuk membandingkannya di sini.</p>}
        {baseline.isError && budget === undefined && <p className="m-0 text-sm text-muted-foreground">Budget bulananmu belum dapat dimuat.</p>}
        {share?.isOver && <p className="m-0 text-sm text-warning">Lebih dari budget bulananmu. Pastikan kebutuhan lain tetap aman.</p>}
      </div>
      {firstMonth === null
        ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada setoran yang tercatat. Catat setoran kas setiap kali kamu menambah uang untuk investasi.</p>
        : <div className="grid gap-3"><p className="m-0 text-sm">{describeStreak(streak, signOf(deposits) > 0)}</p><Months months={months} firstMonth={firstMonth} /></div>}
      <Button asChild variant="secondary" className="justify-self-start"><Link href="/portfolio?add=contribution"><Icon name="plus" />Catat setoran</Link></Button>
    </article>
  );
}

export function Contributions() {
  const query = usePortfolioContributions();
  return (
    <Section id="dashboard-contributions" title="Setoran rutin">
      <Loading query={query} what="Setoran" className="h-64">{(contributions) => <ContributionFigures contributions={contributions} />}</Loading>
    </Section>
  );
}

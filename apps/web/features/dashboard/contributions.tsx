import type { PortfolioContributions } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { Moon } from "@/components/data/moon";
import { signOf } from "@/lib/format";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { usePortfolioContributions } from "@/lib/queries/portfolio";
import { Amount } from "./amount";
import { Loading, Section } from "./section";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT_MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", timeZone: "UTC" });
const dateOf = (month: string) => new Date(`${month}-01T00:00:00Z`);
const nameOf = (month: string) => MONTH.format(dateOf(month));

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

/** The smallest crescent that can still be seen. */
const SLIVER = 0.1;

/** A moon for every month, as full as the deposit is next to the budget. Without a budget, any deposit fills it. */
function Months({ months, firstMonth, budget }: Pick<PortfolioContributions, "months" | "firstMonth"> & { budget: string | undefined }) {
  return (
    <ul aria-label={`Setoran ${months.length} bulan terakhir`} className="m-0 grid list-none grid-cols-6 gap-x-2 gap-y-4 p-0 xs:grid-cols-12 xs:gap-x-1.5">
      {months.map(({ month, deposits }) => {
        const deposited = signOf(deposits) > 0;
        const before = firstMonth === null || month < firstMonth;
        const share = compareWithBudget(deposits, budget);
        return (
          <li key={month} title={nameOf(month)} className="grid justify-items-center gap-1.5 text-tick text-moon-dim last:text-foreground">
            <Moon share={deposited ? Math.max(SLIVER, share === null ? 1 : share.percent / 100) : 0} className={before ? "w-full max-w-8 opacity-45" : "w-full max-w-8"} />
            <span aria-hidden="true">{SHORT_MONTH.format(dateOf(month))}</span>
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
    <div className="grid content-start gap-5">
      <div className="grid gap-1.5">
        <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground"><Amount value={deposits} className="text-2xl font-strong tracking-title text-foreground" /><span>{share !== null && <>dari budget <Amount value={budget} /> </>}bulan ini</span></p>
        {baseline.data === null && <p className="m-0 text-sm text-muted-foreground">Isi budget bulananmu di <Link href="/settings/finances" className="text-iuno-blue-soft underline underline-offset-4">Kondisi keuangan</Link> untuk membandingkannya di sini.</p>}
        {baseline.isError && budget === undefined && <p className="m-0 text-sm text-muted-foreground">Budget bulananmu belum dapat dimuat.</p>}
        {share?.isOver && <p className="m-0 text-sm text-warning">Lebih dari budget bulananmu. Pastikan kebutuhan lain tetap aman.</p>}
      </div>
      {firstMonth === null
        ? <p className="m-0 text-sm text-muted-foreground">Belum ada setoran yang tercatat. Catat setoran kas setiap kali kamu menambah uang untuk investasi.</p>
        : <><Months months={months} firstMonth={firstMonth} budget={budget} /><p className="m-0 text-sm text-muted-foreground">{describeStreak(streak, signOf(deposits) > 0)}{share !== null && " Makin terang bulannya, makin dekat ke budgetmu sekarang."}</p></>}
    </div>
  );
}

export function Contributions() {
  const query = usePortfolioContributions();
  return (
    <Section id="dashboard-contributions" title="Setoran rutin" link={{ href: "/portfolio?add=contribution", label: "Catat setoran" }}>
      <Loading query={query} what="Setoran" className="h-64">{(contributions) => <ContributionFigures contributions={contributions} />}</Loading>
    </Section>
  );
}

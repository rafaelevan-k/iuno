import Link from "next/link";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { useDecisionQuality } from "@/lib/queries/reviews";
import { useRiskAssessment } from "@/lib/queries/risk-profile";
import { useWatchlist } from "@/lib/queries/watchlist";
import { baselineFindings, portfolioFindings, reviewFindings, riskFindings, watchlistFindings, type Finding } from "./findings";
import { Section } from "./section";

type Check = {
  name: string;
  query: { isPending: boolean; isError: boolean; isFetching: boolean; refetch: () => unknown };
  /** Null while there is nothing to judge, for example before the profile is filled in. */
  findings: Finding[] | null;
};

function useChecks(): Check[] {
  const [summary, baseline, risk, watchlist, reviews] = [usePortfolioSummary(), useFinancialBaseline(), useRiskAssessment(), useWatchlist(), useDecisionQuality()];
  return [
    { name: "kas, harga, dan alokasi", query: summary, findings: summary.data && summary.data.transactionCount > 0 ? portfolioFindings(summary.data) : null },
    { name: "dana darurat", query: baseline, findings: baseline.data ? baselineFindings(baseline.data) : null },
    { name: "profil risiko", query: risk, findings: risk.data ? riskFindings(risk.data) : null },
    { name: "jadwal tinjau watchlist", query: watchlist, findings: watchlist.data?.length ? watchlistFindings(watchlist.data) : null },
    { name: "jadwal tinjauan keputusan", query: reviews, findings: reviews.data?.due ? reviewFindings(reviews.data) : null },
  ];
}

const note = "m-0 text-sm text-muted-foreground";

function Failed({ checks }: { checks: Check[] }) {
  return (
    <div role="alert" className="grid justify-items-start gap-3 rounded-md bg-negative/10 p-4 text-sm">
      <p className="m-0"><strong>Belum dapat diperiksa:</strong> {checks.map(({ name }) => name).join(", ")}.</p>
      <Button variant="secondary" disabled={checks.some(({ query }) => query.isFetching)} onClick={() => checks.forEach(({ query }) => void query.refetch())}>Periksa lagi</Button>
    </div>
  );
}

/** What deserves a look, from everything that is recorded. Silence only means all is well once every check succeeded. */
export function Attention() {
  const checks = useChecks();
  const findings = checks.flatMap((check) => check.findings ?? []);
  const failed = checks.filter(({ query }) => query.isError);
  const pending = checks.some(({ query }) => query.isPending);
  const judged = checks.filter((check) => check.findings !== null);
  return (
    <Section id="dashboard-attention" title="Perlu perhatian">
      <div className="grid content-start gap-5">
        {findings.length > 0 && (
          <ul aria-labelledby="dashboard-attention" className="m-0 grid list-none p-0">
            {findings.map(({ key, icon, title, detail, href, action }) => (
              <li key={key} className="group relative -mx-3 flex items-start gap-3.5 rounded-lg p-3 transition-colors hover:bg-card">
                <Icon name={icon} className="mt-0.5 size-5 shrink-0 text-warning" />
                <div className="grid min-w-0 gap-1">
                  <h3 className="m-0 text-sm font-strong">{title}</h3>
                  <p className={note}>{detail}</p>
                  <Link href={href} className="justify-self-start text-sm font-medium text-iuno-blue-soft underline-offset-4 group-hover:underline [--touch-min:0] after:absolute after:inset-0">{action}</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
        {failed.length > 0 && <Failed checks={failed} />}
        {pending && <Skeleton role="status" aria-busy="true" aria-label="Memeriksa yang perlu perhatian" className="h-24 rounded-lg" />}
        {!pending && failed.length === 0 && findings.length === 0 && (judged.length === 0
          ? <p className={note}>Belum ada yang bisa diperiksa. Bagian ini mulai bekerja setelah ada transaksi, kondisi keuangan, atau profil risiko yang tercatat.</p>
          : <div className="grid gap-2"><p className="m-0 flex items-center gap-2 font-strong"><Icon name="check" className="size-5 text-positive" />Tidak ada yang perlu perhatian</p><p className={note}>Sudah diperiksa: {judged.map(({ name }) => name).join(", ")}.</p></div>)}
      </div>
    </Section>
  );
}

import Link from "next/link";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IunoApiError } from "@/lib/api/client";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useDueEntries } from "@/lib/queries/journal";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { useRiskAssessment } from "@/lib/queries/risk-profile";
import { useWatchlist } from "@/lib/queries/watchlist";
import { baselineFindings, journalFindings, portfolioFindings, riskFindings, watchlistFindings, type Finding } from "./findings";
import { panel, Section } from "./section";

type Check = {
  name: string;
  query: { isPending: boolean; isError: boolean; isFetching: boolean; refetch: () => unknown };
  /** Null while there is nothing to judge, for example before the profile is filled in. */
  findings: Finding[] | null;
};

function useChecks(): Check[] {
  const [summary, baseline, risk, watchlist, journal] = [usePortfolioSummary(), useFinancialBaseline(), useRiskAssessment(), useWatchlist(), useDueEntries()];
  // Without its key the journal is off, which nobody can solve from here.
  const journalIsOff = journal.error instanceof IunoApiError && journal.error.code === "JOURNAL_UNAVAILABLE";
  return [
    { name: "kas, harga, dan alokasi", query: summary, findings: summary.data && summary.data.transactionCount > 0 ? portfolioFindings(summary.data) : null },
    { name: "dana darurat", query: baseline, findings: baseline.data ? baselineFindings(baseline.data) : null },
    { name: "profil risiko", query: risk, findings: risk.data ? riskFindings(risk.data) : null },
    { name: "jadwal tinjau watchlist", query: watchlist, findings: watchlist.data?.length ? watchlistFindings(watchlist.data) : null },
    ...(journalIsOff ? [] : [{ name: "jadwal tinjau jurnal", query: journal, findings: journal.data?.items.length ? journalFindings({ due: journal.data.items.length, more: journal.data.pageInfo.hasNextPage }) : null }]),
  ];
}

const note = "m-0 text-sm leading-relaxed text-muted-foreground";

function Failed({ checks }: { checks: Check[] }) {
  return (
    <div role="alert" className="grid justify-items-start gap-3 rounded-md border border-negative/30 bg-negative/5 p-4 text-sm leading-relaxed">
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
      <div className={`${panel} grid content-start gap-5`}>
        {findings.length > 0 && (
          <ul aria-labelledby="dashboard-attention" className="m-0 grid list-none gap-5 p-0">
            {findings.map(({ key, icon, title, detail, href, action }) => (
              <li key={key} className="flex items-start gap-3 border-border not-first:border-t not-first:pt-5">
                <Icon name={icon} className="mt-1 size-4 shrink-0 text-warning" />
                <div className="grid min-w-0 gap-1.5">
                  <h3 className="m-0 text-sm font-strong">{title}</h3>
                  <p className={note}>{detail}</p>
                  <Link href={href} className="inline-flex min-h-touch items-center gap-1.5 justify-self-start text-sm text-iuno-blue-soft underline-offset-4 hover:underline">{action}<Icon name="arrow" className="size-3.5" /></Link>
                </div>
              </li>
            ))}
          </ul>
        )}
        {failed.length > 0 && <Failed checks={failed} />}
        {pending && <Skeleton role="status" aria-busy="true" aria-label="Memeriksa yang perlu perhatian" className="h-24 rounded-lg" />}
        {!pending && failed.length === 0 && findings.length === 0 && (judged.length === 0
          ? <p className={note}>Belum ada yang bisa diperiksa. Bagian ini mulai bekerja setelah ada transaksi, kondisi keuangan, atau profil risiko yang tercatat.</p>
          : <div className="grid gap-3"><Badge variant="positive"><Icon name="check" />Tidak ada yang perlu perhatian</Badge><p className={note}>Sudah diperiksa: {judged.map(({ name }) => name).join(", ")}.</p></div>)}
      </div>
    </Section>
  );
}

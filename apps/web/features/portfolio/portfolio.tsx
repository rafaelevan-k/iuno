"use client";

import type { PortfolioSummary, PortfolioTransaction } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Figure } from "@/components/data/figure";
import { HeroAmount } from "@/components/data/hero-amount";
import { DateTime, Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { announce } from "@/components/saved-outcome";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SCENARIOS_PAGE } from "@/features/scenarios/scenario-address";
import { NotYetCounted } from "@/features/sync/pending-notice";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import { usePending, type PendingTransaction } from "@/lib/offline/pending";
import { useInstruments } from "@/lib/queries/instruments";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { CashIncompleteNotice } from "./cash-incomplete-notice";
import { HoldingsTab } from "./holdings-tab";
import { IncomeCostsTab } from "./income-costs-tab";
import { PerformanceTab } from "./performance-tab";
import { TransactionDialog } from "./transaction-dialog";
import { readFilters } from "./transaction-filters";
import type { TransactionType } from "./transaction-types";
import { TransactionsTab } from "./transactions-tab";

const TABS = { holdings: "Kepemilikan", performance: "Kinerja", transactions: "Transaksi", income: "Pendapatan & biaya" } as const;
type Tab = keyof typeof TABS;
const isTab = (value: string | null): value is Tab => value !== null && Object.hasOwn(TABS, value);

function Totals({ summary, updating }: { summary: PortfolioSummary; updating: boolean }) {
  const pending = usePending();
  return (
    <section aria-label="Ringkasan" aria-busy={updating} className="grid gap-6">
      <div className="grid gap-2 [--text-hero:clamp(2rem,1.6rem+1.7vw,2.75rem)]">
        <h2 className="m-0 text-sm font-medium text-muted-foreground">Nilai portofolio</h2>
        <HeroAmount value={summary.totalValue} />
        <p className="m-0 text-xs text-muted-foreground">Per <DateTime value={summary.asOf} />, dari {summary.transactionCount} transaksi aktif</p>
        <NotYetCounted pending={pending} />
      </div>
      <dl className="m-0 grid gap-x-4 gap-y-5 border-t border-border pt-5 2xs:grid-cols-2 xl:grid-cols-4">
        <Figure term="Kas tercatat"><Money value={summary.cashBalance} /></Figure>
        <Figure term="Modal tercatat" explains="cost-basis" note="Untuk unit yang masih dimiliki"><Money value={summary.investedAmount} /></Figure>
        <Figure term="Laba/rugi belum terealisasi" explains="unrealized-gain" note="Memakai harga terakhir"><Money signed value={summary.unrealizedPnl} /></Figure>
        <Figure term="Laba/rugi terealisasi" explains="realized-gain" note="Dari unit yang sudah dijual"><Money signed value={summary.realizedPnl} /></Figure>
      </dl>
    </section>
  );
}

export default function Portfolio() {
  const address = useSearchParams();
  const filters = useMemo(() => readFilters(address), [address]);
  // The goals page links to the history of one goal with only `?goal=`.
  const named = address.get("tab");
  const tab: Tab = isTab(named) ? named : filters.goalId === undefined ? "holdings" : "transactions";
  const summaryQuery = usePortfolioSummary();
  const instrumentsQuery = useInstruments();
  const queries = [summaryQuery, instrumentsQuery];
  const failed = queries.filter((query) => query.isError);
  const loading = queries.some((query) => query.isFetching);
  const summary = summaryQuery.data;
  const [opened, setDialog] = useState<{ editing: PortfolioTransaction | null; pending?: PendingTransaction | undefined; type: TransactionType } | null>(null);
  // Links from other pages open the dialog with `?add=`.
  const requested = ["transaction", "contribution"].includes(address.get("add") ?? "");
  const dialog = opened ?? (requested ? { editing: null, type: "cash_deposit" as const } : null);
  const recordDeposit = () => setDialog({ editing: null, type: "cash_deposit" });

  function closeDialog() {
    setDialog(null);
    // Without this, reloading would open the dialog again.
    if (requested) changeAddress((url) => url.searchParams.delete("add"));
  }

  function openTab(next: string) {
    // The `#…` named something in the tab that closes.
    changeAddress((url) => { url.searchParams.set("tab", next); url.hash = ""; });
  }

  return (
    <div className="grid gap-8">
      <PageHeader
        title="Portofolio"
        about="Semuanya dihitung dari transaksi yang kamu catat. Iuno tidak pernah bertransaksi sendiri."
        actions={<>
          <Button asChild variant="secondary"><Link href="/portfolio/import"><Icon name="upload" />Impor CSV</Link></Button>
          <Button asChild variant="secondary"><Link href={SCENARIOS_PAGE}><Icon name="trend" />Simulasi skenario</Link></Button>
        </>}
      />
      {failed[0] && <ErrorState title={summary ? "Data terbaru belum dapat dimuat" : "Data portofolio belum dapat dimuat"} description={describeApiError(failed[0].error)} retrying={loading} onRetry={() => failed.forEach((query) => void query.refetch())} />}
      {summary === undefined ? !summaryQuery.isError && <ContentSkeleton shape="list" /> : <>
        <CashIncompleteNotice gap={summary.cashIncomplete} action={<Button variant="secondary" onClick={recordDeposit}>Catat setoran</Button>} />
        <Totals summary={summary} updating={loading} />
        <Tabs value={tab} onValueChange={openTab} className="gap-6">
          <TabsList aria-label="Bagian portofolio">{Object.entries(TABS).map(([value, label]) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}</TabsList>
          <TabsContent value="holdings"><HoldingsTab summary={summary} /></TabsContent>
          <TabsContent value="performance"><PerformanceTab summary={summary} /></TabsContent>
          <TabsContent value="transactions">
            <TransactionsTab
              filters={filters}
              instruments={instrumentsQuery.data}
              onEdit={(editing, pending) => setDialog({ editing, pending, type: "cash_deposit" })}
            />
          </TabsContent>
          <TabsContent value="income"><IncomeCostsTab incomeAndCosts={summary.incomeAndCosts} /></TabsContent>
        </Tabs>
      </>}
      {dialog && <TransactionDialog editing={dialog.editing} pending={dialog.pending} instruments={instrumentsQuery.data} initialType={dialog.type} initialGoalId={tab === "transactions" ? filters.goalId : undefined} onClose={closeDialog} onSaved={(outcome) => { closeDialog(); announce(outcome); }} />}
    </div>
  );
}

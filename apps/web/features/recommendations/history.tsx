"use client";

import type { RecommendationAction, RecommendationListItem } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef } from "react";
import { CONFIDENCE_LABELS } from "@/components/data/status";
import { DateTime, Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/ui/choice";
import { SelectItem } from "@/components/ui/select";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { changeAddress } from "@/lib/change-address";
import { useRecommendationHistory } from "@/lib/queries/recommendations";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { cn } from "@/lib/utils";
import { ACTIONS } from "./actions";
import { readHistoryFilter, writeHistoryFilter } from "./history-filter";
import { recommendationPage, REQUEST_PAGE } from "./request-address";

const ALL = "all";
const linkId = (id: string) => `recommendation-${id}`;
const show = (action: RecommendationAction | undefined) => changeAddress((url) => writeHistoryFilter(url, { action }));

function Item({ item }: { item: RecommendationListItem }) {
  const { label, icon, tone } = ACTIONS[item.action];
  return (
    <li className="relative grid gap-3 rounded-xl border border-border bg-panel p-4 transition-colors hover:bg-white/2 xs:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Badge variant={tone}><Icon name={icon} />{label}</Badge>
        <span className="text-xs text-muted-foreground"><DateTime value={item.createdAt} /></span>
      </div>
      {/* The whole card opens the recommendation. */}
      <h2 className="m-0 text-base leading-relaxed font-normal"><Link id={linkId(item.id)} href={recommendationPage(item.id)} className="text-foreground wrap-anywhere after:absolute after:inset-0">{item.summary}</Link></h2>
      <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="wrap-anywhere">{item.goal === null ? "Semua tujuan aktif" : `Tujuan ${item.goal.name}`}</span>
        <span>Diajukan <Money value={item.amount} /></span>
        <span>Sisa kas <Money value={item.remainingCash} /></span>
        <span>Keyakinan {CONFIDENCE_LABELS[item.confidence].toLowerCase()}</span>
      </p>
    </li>
  );
}

export default function RecommendationHistory() {
  const parameters = useSearchParams();
  const { action } = useMemo(() => readHistoryFilter(parameters), [parameters]);
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useRecommendationHistory(action);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterRender = useFocusAfterRender();
  const items = data?.pages.flatMap((page) => page.items);

  async function loadMore() {
    const before = items?.length ?? 0;
    const { data: loaded } = await fetchNextPage();
    const next = loaded?.pages.flatMap((page) => page.items)[before];
    // Where the reading goes on; the button may be gone.
    if (next) focusAfterRender(() => document.getElementById(linkId(next.id)));
  }

  return (
    <div className="grid gap-6">
      <header className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end">
        <div className="grid gap-3">
          <h1 ref={heading} tabIndex={-1} className="m-0 font-display text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-display outline-none">Rekomendasi</h1>
          <p className="m-0 max-w-[620px] leading-relaxed text-muted-foreground">Semua hasil analisismu, termasuk yang menyarankan untuk tidak membeli. Isinya tidak berubah walaupun harga atau kondisimu berubah.</p>
        </div>
        <Button asChild className="md:shrink-0"><Link href={REQUEST_PAGE}><Icon name="spark" />Minta rekomendasi</Link></Button>
      </header>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="w-full xs:w-64">
          <Choice label="Hasil" value={action ?? ALL} onChange={(value) => show(value === ALL ? undefined : value as RecommendationAction)}>
            <SelectItem value={ALL}>Semua hasil</SelectItem>
            {Object.entries(ACTIONS).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </Choice>
        </div>
        <p role="status" className="m-0 text-sm text-muted-foreground">{items === undefined || isPlaceholderData ? error ? "" : "Memuat rekomendasi…" : hasNextPage ? `${items.length} rekomendasi terbaru dimuat` : `${items.length} rekomendasi`}</p>
      </div>

      {error && !isFetchNextPageError && <ErrorState title={items ? "Rekomendasi terbaru belum dapat dimuat" : "Rekomendasi belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {items === undefined ? !error && <ContentSkeleton shape="rows" /> : items.length === 0
        ? action === undefined
          ? <EmptyState as="h2" icon="spark" title="Belum ada rekomendasi" description="Isi nominal dan tujuannya, lalu Iuno memeriksa pilihan yang ada di katalogmu." action={<Button asChild><Link href={REQUEST_PAGE}>Minta yang pertama</Link></Button>} />
          : <EmptyState as="h2" icon="search" title={`Belum ada hasil "${ACTIONS[action].label}"`} description="Pilih hasil lain untuk melihat rekomendasimu yang sebelumnya." action={<Button variant="secondary" onClick={() => { show(undefined); heading.current?.focus(); }}>Tampilkan semua</Button>} />
        : <ul aria-label="Riwayat rekomendasi" aria-busy={isPlaceholderData} className={cn("m-0 grid list-none gap-3 p-0 transition-opacity", isPlaceholderData && "opacity-60")}>{items.map((item) => <Item key={item.id} item={item} />)}</ul>}
      {isFetchNextPageError && <ErrorState title="Rekomendasi berikutnya belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void (error instanceof IunoApiError && error.code === "INVALID_CURSOR" ? refetch() : loadMore())} />}
      {hasNextPage && !isPlaceholderData && !isFetchNextPageError && <Button variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
    </div>
  );
}

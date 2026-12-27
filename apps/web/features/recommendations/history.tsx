"use client";

import type { RecommendationAction, RecommendationListItem } from "@iuno/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { CONFIDENCE_LABELS } from "@/components/data/status";
import { DateTime, Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { PageHeader } from "@/components/page-header";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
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
import { PriceAge } from "./price-age";
import { recommendationPage, REQUEST_PAGE } from "./request-address";

const ALL = "all";
const linkId = (id: string) => `recommendation-${id}`;
const show = (action: RecommendationAction | undefined) => changeAddress((url) => writeHistoryFilter(url, { action }));

function Item({ item }: { item: RecommendationListItem }) {
  const { label, icon, tone } = ACTIONS[item.action];
  return (
    <li className="group relative flex items-start gap-4 rounded-xl bg-card p-4 shadow-lit transition-colors hover:bg-crater xs:p-5 sm:gap-5">
      <IconDisc icon={icon} tone={tone} />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><span className="text-muted-foreground">{label}</span><DateTime value={item.createdAt} className="text-xs text-muted-foreground" /></p>
        {/* The whole card opens the recommendation. */}
        <h2 className="m-0 max-w-[68ch] text-lg leading-snug font-strong"><Link id={linkId(item.id)} href={recommendationPage(item.id)} className="text-foreground wrap-anywhere after:absolute after:inset-0 after:rounded-xl">{item.summary}</Link></h2>
        <p className="m-0 mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <span className="wrap-anywhere">{item.goal === null ? "Semua tujuan aktif" : `Tujuan ${item.goal.name}`}</span>
          <span>Diajukan <Money value={item.amount} /></span>
          <span>Sisa kas <Money value={item.remainingCash} /></span>
          <span>Keyakinan {CONFIDENCE_LABELS[item.confidence].toLowerCase()}</span>
          <PriceAge item={item} />
        </p>
      </div>
      <Icon name="chevron" className="mt-3 hidden size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-slow) group-hover:translate-x-1 sm:block" />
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
      <PageHeader
        title="Rekomendasi"
        about="Semua hasil analisismu, termasuk saran untuk tidak membeli. Isinya tetap seperti saat dibuat."
        headingRef={heading}
        actions={<Button asChild><Link href={REQUEST_PAGE}><Icon name="spark" />Minta rekomendasi</Link></Button>}
      />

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
      {hasNextPage && !isPlaceholderData && !isFetchNextPageError && <OnlineButton variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</OnlineButton>}
    </div>
  );
}

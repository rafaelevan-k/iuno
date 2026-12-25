"use client";

import type { FinancialBaseline, WatchlistItem } from "@iuno/contracts";
import Link from "next/link";
import { useMemo, useRef } from "react";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requestAddress } from "@/features/recommendations/request-address";
import { describeApiError } from "@/lib/api/errors";
import { describeInstrument } from "@/lib/asset-classes";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useWatchlist } from "@/lib/queries/watchlist";
import type { OpenForm } from "./explore-dialog";
import { INSTRUMENT_STATUSES } from "./labels";
import { useStopWatching } from "./use-stop-watching";
import { watchButtonId } from "./watch-button";
import { BudgetHint, WatchAlerts, WatchFacts } from "./watch-facts";

const names = new Intl.Collator("id", { sensitivity: "base", numeric: true });

/** What needs attention first, then by name. */
const byAttention = (one: WatchlistItem, other: WatchlistItem) =>
  Number(other.alerts.length > 0) - Number(one.alerts.length > 0) || names.compare(one.instrument.name, other.instrument.name);

function WatchCard({ item, baseline, onEdit, onRemove, removing }: { item: WatchlistItem; baseline: FinancialBaseline | null | undefined; onEdit: () => void; onRemove: () => void; removing: boolean }) {
  const { instrument, reason, note, alerts } = item;
  const { id, name, symbol, assetClass, status } = instrument;
  return (
    <li className="grid min-w-0 content-start gap-5 rounded-xl bg-card shadow-lit p-4 xs:p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <InstrumentMark instrument={instrument} />
        <div className="grid min-w-0 flex-1 basis-40 justify-items-start gap-0.5">
          <h3 className="m-0 text-lg font-strong"><Link href={`/explore/${id}`} className="wrap-anywhere text-foreground underline-offset-4 hover:underline">{name}</Link></h3>
          <p className="m-0 text-xs text-muted-foreground">{describeInstrument({ symbol, assetClass })}</p>
          {status !== "active" && <Badge variant="warning" className="mt-1">{INSTRUMENT_STATUSES[status]}</Badge>}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button id={watchButtonId(id)} variant="secondary" aria-label={`Ubah pantauan ${name}`} onClick={onEdit}>Ubah</Button>
          <OnlineButton variant="ghost" disabled={removing} aria-label={`Hapus ${name} dari watchlist`} onClick={onRemove}>Hapus</OnlineButton>
        </div>
      </div>
      <WatchAlerts alerts={alerts} />
      <p className="m-0 text-sm leading-relaxed wrap-anywhere">{reason}</p>
      <WatchFacts item={item} baseline={baseline} />
      {note !== null && <p className="m-0 border-t border-border pt-4 text-sm leading-relaxed whitespace-pre-line text-muted-foreground wrap-anywhere">{note}</p>}
      {status === "active" && <Button asChild variant="outline" className="justify-self-start"><Link href={requestAddress({ instrumentIds: [id] })} aria-label={`Minta rekomendasi untuk ${name}`}><Icon name="spark" />Minta rekomendasi</Link></Button>}
    </li>
  );
}

export function WatchlistTab({ onOpen, onOpenCatalog }: { onOpen: OpenForm; onOpenCatalog: () => void }) {
  const { data, error, isFetching, refetch } = useWatchlist();
  const { data: baseline } = useFinancialBaseline();
  const { stop, pending } = useStopWatching();
  const heading = useRef<HTMLHeadingElement>(null);
  const items = useMemo(() => data && [...data].sort(byAttention), [data]);
  const waiting = items?.filter(({ alerts }) => alerts.length > 0).length ?? 0;
  return (
    <section aria-labelledby="watchlist-heading" className="grid gap-5">
      <div className="grid">
        <h2 ref={heading} id="watchlist-heading" tabIndex={-1} className="sr-only">Watchlist</h2>
        <p role="status" className="m-0 text-sm text-muted-foreground">{items ? `${items.length} instrumen dipantau${waiting > 0 ? `, ${waiting} perlu perhatian` : ""}` : error ? "" : "Memuat watchlist…"}</p>
      </div>
      {baseline === null && items !== undefined && items.length > 0 && <BudgetHint />}
      {error && <ErrorState title={items ? "Data terbaru belum dapat dimuat" : "Watchlist belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {items === undefined ? !error && <ContentSkeleton shape="list" /> : items.length === 0
        ? <EmptyState icon="bell" title="Belum ada yang dipantau" description="Pilih “Pantau” pada instrumen di katalog, lalu tulis alasan dan target harganya. Iuno memberi tahu saat ada yang perlu kamu lihat." action={<Button variant="secondary" onClick={onOpenCatalog}>Buka katalog</Button>} />
        : (
          <ul aria-label="Instrumen yang dipantau" className="m-0 grid list-none items-start gap-4 p-0 xl:grid-cols-2">
            {items.map((item) => (
              <WatchCard
                key={item.id}
                item={item}
                baseline={baseline}
                removing={pending}
                onEdit={() => onOpen({ kind: "watch", instrument: item.instrument, item, from: watchButtonId(item.instrument.id) })}
                onRemove={() => stop(item, () => heading.current?.focus())}
              />
            ))}
          </ul>
        )}
    </section>
  );
}

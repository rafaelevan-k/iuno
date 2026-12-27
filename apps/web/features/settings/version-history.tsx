import type { CursorPageInfo } from "@iuno/contracts";
import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";

type Version = { id: string; version: number; effectiveFrom: string; effectiveTo: string | null };
/** One thing that differs from the version before. `before` is undefined in the first version. */
export type Change = { name: string; before: React.ReactNode | undefined; after: React.ReactNode };

type VersionHistoryProps<Item extends Version> = {
  query: UseInfiniteQueryResult<InfiniteData<{ items: Item[]; pageInfo: CursorPageInfo }>>;
  /** Everything that is in it when there was none before. */
  compare: (item: Item, previous: Item | undefined) => Change[];
};

/** Every version with what it changed, the newest first. */
export function VersionHistory<Item extends Version>({ query, compare }: VersionHistoryProps<Item>) {
  const id = useId();
  const focus = useFocusAfterRender();
  const { data, error, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = query;
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  // What the last one changed is only known together with the one before it.
  const shown = hasNextPage ? items.slice(0, -1) : items;

  async function showMore() {
    const first = shown.length;
    await fetchNextPage();
    focus(() => document.getElementById(`${id}-${first}`));
  }

  return (
    <section aria-labelledby={id} className="grid gap-5">
      <div className="grid gap-1.5">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">Riwayat</h2>
        <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">Setiap versi dibandingkan dengan versi sebelumnya. Versi lama tidak bisa diubah, jadi kamu selalu bisa melihat dasar dari rekomendasi yang dulu.</p>
      </div>
      {data === undefined
        ? error === null
          ? <div role="status" aria-busy="true"><span className="sr-only">Memuat riwayat…</span><Skeleton className="h-32 rounded-xl" /></div>
          : <div role="alert" className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">Riwayatnya belum bisa dimuat. {describeApiError(error)}</p><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button></div>
        : <ol className="m-0 grid list-none gap-0 p-0">
          {shown.map((item, index) => {
            const previous = items[index + 1];
            const changes = compare(item, previous);
            return (
              <li key={item.id} className="grid gap-3 border-t border-border py-5 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 id={`${id}-${index}`} tabIndex={-1} className="m-0 scroll-mt-32 text-sm font-strong outline-none">Versi {item.version}</h3>
                  {item.effectiveTo === null && <Badge>Berlaku sekarang</Badge>}
                  <p className="m-0 text-sm text-muted-foreground">{formatDate(item.effectiveFrom)}{item.effectiveTo !== null && ` sampai ${formatDate(item.effectiveTo)}`}</p>
                </div>
                {changes.length === 0
                  ? <p className="m-0 text-sm text-muted-foreground">Tidak ada angka yang berubah.</p>
                  : <dl className="m-0 grid gap-2 text-sm">
                    {changes.map(({ name, before, after }) => (
                      <div key={name} className="grid gap-x-4 gap-y-0.5 xs:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                        <dt className="text-muted-foreground">{name}</dt>
                        <dd className="m-0">{before !== undefined && <><span className="text-muted-foreground"><span className="sr-only">dari </span>{before}</span><span aria-hidden="true" className="px-2 text-muted-foreground">→</span><span className="sr-only"> menjadi </span></>}<span className="font-strong">{after}</span></dd>
                      </div>
                    ))}
                  </dl>}
              </li>
            );
          })}
        </ol>}
      {hasNextPage && <Button variant="secondary" className="justify-self-start" disabled={isFetchingNextPage} onClick={() => void showMore()}>{isFetchingNextPage ? "Memuat…" : "Tampilkan yang lebih lama"}</Button>}
      {data !== undefined && error !== null && <p role="alert" className="m-0 text-sm text-negative">{describeApiError(error)}</p>}
    </section>
  );
}

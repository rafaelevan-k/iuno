import type { Instrument, WatchlistItem } from "@iuno/contracts";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api/errors";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useWatchlist } from "@/lib/queries/watchlist";
import { useStopWatching } from "./use-stop-watching";
import { WatchAlerts, WatchFacts } from "./watch-facts";

const EDIT_BUTTON = "watch-instrument";

/** What the user wrote about this instrument, on its own page. */
export function WatchPanel({ instrument, onEdit }: { instrument: Instrument; onEdit: (item: WatchlistItem | null) => void }) {
  const { data, error } = useWatchlist();
  const { data: baseline } = useFinancialBaseline();
  const { stop, pending } = useStopWatching();
  if (data === undefined) {
    return error
      ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Watchlist belum dapat dimuat. {describeApiError(error)}</p>
      : <p role="status" className="m-0 text-sm text-muted-foreground">Memuat watchlist…</p>;
  }
  const item = data.find((watched) => watched.instrument.id === instrument.id) ?? null;
  return (
    <>
      {item === null ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Kamu belum memantau instrumen ini. Tulis alasan dan targetmu, lalu Iuno memberi tahu saat ada yang perlu dilihat.</p> : <>
        <WatchAlerts alerts={item.alerts} />
        <p className="m-0 text-sm leading-relaxed wrap-anywhere">{item.reason}</p>
        <WatchFacts item={item} baseline={baseline} />
        {item.note !== null && <p className="m-0 border-t border-border pt-4 text-sm leading-relaxed whitespace-pre-line text-muted-foreground wrap-anywhere">{item.note}</p>}
      </>}
      <div className="flex flex-wrap gap-2">
        {/* The same button before and after, so the focus stays on it. */}
        <Button id={EDIT_BUTTON} variant="secondary" onClick={() => onEdit(item)}>{item === null ? "Pantau" : "Ubah pantauan"}</Button>
        {item !== null && <OnlineButton variant="ghost" disabled={pending} onClick={() => stop(item, () => document.getElementById(EDIT_BUTTON)?.focus())}>Hapus dari watchlist</OnlineButton>}
      </div>
    </>
  );
}

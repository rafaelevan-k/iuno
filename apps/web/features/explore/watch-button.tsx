import type { Instrument } from "@iuno/contracts";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useWatchlist } from "@/lib/queries/watchlist";
import type { OpenForm } from "./explore-dialog";

export const watchButtonId = (instrumentId: string) => `instrument-${instrumentId}-watch`;

/** Starts watching an instrument, or changes what was written about it. Left out while that is unknown because of an error. */
export function WatchButton({ instrument, onOpen }: { instrument: Instrument; onOpen: OpenForm }) {
  const { data: items, isError } = useWatchlist();
  if (items === undefined && isError) return null;
  const item = items?.find((watched) => watched.instrument.id === instrument.id) ?? null;
  const id = watchButtonId(instrument.id);
  return (
    <Button id={id} variant="ghost" className="px-3" disabled={items === undefined} aria-label={item ? `Dipantau, ubah pantauan ${instrument.name}` : `Pantau ${instrument.name}`} onClick={() => onOpen({ kind: "watch", instrument, item, from: id })}>
      {item ? <><Icon name="check" />Dipantau</> : "Pantau"}
    </Button>
  );
}

import type { CreateWatchlistItem, WatchlistItem } from "@iuno/contracts";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { useRemoveWatch, useSaveWatch } from "@/lib/queries/watchlist";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

const toInput = ({ instrument, reason, note, targetPrice, targetYield, reviewOn }: WatchlistItem): CreateWatchlistItem => ({
  instrumentId: instrument.id,
  reason,
  note,
  targetPrice: targetPrice && { direction: targetPrice.direction, unitPrice: targetPrice.unitPrice },
  targetYield,
  reviewOn,
});

/** Removes an instrument at once, and offers to put it back with everything that was written about it. */
export function useStopWatching() {
  const remove = useRemoveWatch();
  const save = useSaveWatch();
  const keyFor = useIdempotencyKey();

  function restore(item: WatchlistItem, idempotencyKey: string) {
    const { name } = item.instrument;
    // The page that shows the message may be another one by now, so this cannot rely on callbacks of `mutate`.
    save.mutateAsync({ item: null, input: toInput(item), idempotencyKey }).then(
      () => toast.success("Dipantau lagi", name),
      (error: unknown) => toast.error(`${name} belum dipantau lagi`, describeApiError(error), { label: "Coba lagi", onClick: () => restore(item, idempotencyKey) }),
    );
  }

  return {
    pending: remove.isPending,
    stop(item: WatchlistItem, onRemoved: () => void) {
      if (remove.isPending) return;
      const { name } = item.instrument;
      remove.mutate({ item, idempotencyKey: keyFor([item.id, item.version]) }, {
        onSuccess: () => {
          toast.success("Tidak lagi dipantau", name, { label: "Urungkan", onClick: () => restore(item, crypto.randomUUID()) });
          onRemoved();
        },
        onError: (error) => toast.error(`${name} masih dipantau`, describeApiError(error)),
      });
    },
  };
}

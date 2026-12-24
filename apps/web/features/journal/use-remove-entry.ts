import type { JournalEntry } from "@iuno/contracts";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { useRemoveEntry, useRestoreEntry } from "@/lib/queries/journal";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

/** Removes an entry at once, and offers to bring it back. */
export function useRemoveWithUndo() {
  const remove = useRemoveEntry();
  const restore = useRestoreEntry();
  const keyFor = useIdempotencyKey();

  function undo(id: string, idempotencyKey: string) {
    // The page that shows the message may be another one by now, so this cannot rely on callbacks of `mutate`.
    restore.mutateAsync({ id, idempotencyKey }).then(
      () => toast.success("Jurnal dikembalikan"),
      (error: unknown) => toast.error("Jurnal belum dikembalikan", describeApiError(error), { label: "Coba lagi", onClick: () => undo(id, idempotencyKey) }),
    );
  }

  return {
    removing: remove.isPending,
    remove(entry: JournalEntry, onRemoved: () => void) {
      if (remove.isPending) return;
      remove.mutate({ entry, idempotencyKey: keyFor([entry.id, entry.version]) }, {
        onSuccess: () => {
          toast.success("Jurnal dihapus", undefined, { label: "Urungkan", onClick: () => undo(entry.id, crypto.randomUUID()) });
          onRemoved();
        },
        onError: (error) => toast.error("Jurnal belum dihapus", describeApiError(error)),
      });
    },
  };
}

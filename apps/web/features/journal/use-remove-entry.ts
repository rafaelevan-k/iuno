import type { JournalEntry } from "@iuno/contracts";
import { announce, describeSaved } from "@/components/saved-outcome";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import type { PendingEntry } from "@/lib/offline/pending";
import { useBringUpToDate, useDiscardChange, useSaveChange, type Saved } from "@/lib/queries/changes";
import { useRestoreEntry } from "@/lib/queries/journal";

/** Removes an entry at once, and offers to bring it back. */
export function useRemoveWithUndo() {
  const change = useSaveChange();
  const discard = useDiscardChange();
  const bringUpToDate = useBringUpToDate();
  const restore = useRestoreEntry();

  // The page that shows the message may be another one by now, so this cannot rely on callbacks of `mutate`.
  async function undo(entry: JournalEntry, saved: Saved, earlier: PendingEntry | undefined, idempotencyKey: string) {
    try {
      let seen = entry;
      if (saved.at === "server" || !await discard(entry.id)) {
        // The server may have removed it, or is still going to.
        await bringUpToDate(entry.id);
        seen = { ...entry, version: (await restore.mutateAsync({ id: entry.id, idempotencyKey })).version };
      }
      if (earlier?.data) await change.mutateAsync({ entity: "journal_entry", entityId: entry.id, seen, data: earlier.data });
      toast.success("Jurnal dikembalikan");
    } catch (error) {
      toast.error("Jurnal belum dikembalikan", describeApiError(error), { label: "Coba lagi", onClick: () => void undo(entry, saved, earlier, idempotencyKey) });
    }
  }

  return {
    removing: change.isPending,
    remove(entry: JournalEntry, earlier: PendingEntry | undefined, onRemoved: () => void) {
      if (change.isPending) return;
      change.mutate({ entity: "journal_entry", entityId: entry.id, seen: entry, after: earlier && { id: earlier.id, data: earlier.data }, data: null }, {
        onSuccess: (saved) => {
          if (saved.at === "conflict") announce(describeSaved(saved, { title: "" }));
          else toast.success("Jurnal dihapus", saved.at === "device" ? "Server menyusul begitu bisa dihubungi." : undefined, { label: "Urungkan", onClick: () => void undo(entry, saved, earlier, crypto.randomUUID()) });
          onRemoved();
        },
        onError: (error) => toast.error("Jurnal belum dihapus", describeApiError(error)),
      });
    },
  };
}

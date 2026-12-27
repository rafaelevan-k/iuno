import type { AccountDeletion } from "@iuno/contracts";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { useCancelAccountDeletion } from "@/lib/queries/privacy";

/** When everything goes, and the way to keep it after all. */
export function PlannedDeletion({ deletion: { id, requestedAt, scheduledFor } }: { deletion: AccountDeletion }) {
  const cancel = useCancelAccountDeletion();
  const keep = () => { if (!cancel.isPending) cancel.mutate(undefined, { onSuccess: () => toast.success("Akunmu tidak jadi dihapus", "Notifikasi di perangkatmu perlu dinyalakan lagi.") }); };
  return (
    <div className="grid justify-items-start gap-5 rounded-xl border border-warning/35 bg-warning/10 p-5 text-sm leading-relaxed sm:p-7">
      <div className="grid gap-1.5">
        <p className="m-0 text-base font-strong">Akunmu dihapus pada <DateTime value={scheduledFor} /></p>
        <p className="m-0">Semua datamu hilang saat itu, paling lambat satu jam setelahnya, dan tidak bisa dikembalikan. Sampai waktunya, kamu masih bisa memakai Iuno seperti biasa atau membatalkannya. Masuk lagi saja tidak membatalkan.</p>
      </div>
      <dl className="m-0 grid gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-[auto_1fr]">
        <dt>Diminta</dt><dd className="m-0 text-foreground"><DateTime value={requestedAt} /></dd>
        <dt>Nomor bukti</dt><dd className="m-0 font-mono wrap-anywhere text-foreground">{id}</dd>
      </dl>
      {cancel.error !== null && <p role="alert" className="m-0 text-negative">{describeApiError(cancel.error)}</p>}
      <OnlineButton aria-disabled={cancel.isPending} onClick={keep}>{cancel.isPending ? "Membatalkan…" : "Batalkan penghapusan"}</OnlineButton>
    </div>
  );
}

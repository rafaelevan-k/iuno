import type { ImportBatch } from "@iuno/contracts";
import { useState } from "react";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { useImportHistory, useRollBackImport } from "@/lib/queries/imports";

const HEADING = "import-history";
const SHOWN_REASONS = 10;

/** The transactions that keep an import from being taken back, as the API wrote them. */
function blockersOf(error: unknown): { id: string; message: string }[] {
  const issues = error instanceof IunoApiError ? error.problem?.errors ?? [] : [];
  return issues.flatMap(({ path: [part, id], message }) => part === "transactions" ? [{ id: String(id), message }] : []);
}

export function ImportHistory() {
  const history = useImportHistory();
  const [target, setTarget] = useState<ImportBatch | null>(null);
  const items = history.data?.pages.flatMap((page) => page.items);
  return (
    <section aria-labelledby={HEADING} className="grid gap-5">
      <h2 id={HEADING} tabIndex={-1} className="m-0 text-section font-strong tracking-title outline-none">Riwayat impor</h2>
      {history.isError && <ErrorState as="h3" title="Riwayat impor belum dapat dimuat" description={describeApiError(history.error)} retrying={history.isFetching} onRetry={() => void (history.isFetchNextPageError ? history.fetchNextPage() : history.refetch())} />}
      {items === undefined ? !history.isError && <ContentSkeleton shape="rows" /> : items.length === 0
        ? <EmptyState icon="upload" title="Belum ada impor" description="File yang sudah disimpan ke ledger muncul di sini, dan bisa dibatalkan seluruhnya." />
        : (
          <ul aria-labelledby={HEADING} className="m-0 grid list-none gap-3 p-0">
            {items.map((batch) => (
              <li key={batch.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-xl bg-card shadow-lit p-4">
                <div className="grid min-w-0 gap-1">
                  <span className="text-base font-strong wrap-anywhere">{batch.fileName}</span>
                  <span className="text-xs text-muted-foreground">{batch.importedCount} transaksi, <DateTime value={batch.committedAt} /></span>
                </div>
                {batch.status === "rolled_back"
                  ? <Badge variant="negative">Dibatalkan</Badge>
                  : <Button variant="outline" onClick={() => setTarget(batch)}>Batalkan impor <span className="sr-only">{batch.fileName}</span></Button>}
              </li>
            ))}
          </ul>
        )}
      {history.hasNextPage && <Button variant="secondary" className="justify-self-center" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>{history.isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
      {target && <RollbackConfirmation batch={target} onClose={() => setTarget(null)} />}
    </section>
  );
}

function RollbackConfirmation({ batch, onClose }: { batch: ImportBatch; onClose: () => void }) {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const { mutate, isPending, error } = useRollBackImport();
  const blockers = blockersOf(error);
  const confirm = () => mutate({ id: batch.id, idempotencyKey }, {
    onSuccess: () => {
      onClose();
      toast.success("Impor dibatalkan", `${batch.importedCount} transaksi dari ${batch.fileName} tidak lagi dihitung.`);
    },
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isPending) onClose(); }}>
      {/* The button that opened this is gone after a success. */}
      <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); document.getElementById(HEADING)?.focus(); }}>
        <DialogHeader>
          <DialogTitle>Batalkan impor ini?</DialogTitle>
          <DialogDescription className="wrap-anywhere">{batch.importedCount} transaksi dari {batch.fileName} tidak lagi dihitung. Riwayatnya tetap disimpan.</DialogDescription>
        </DialogHeader>
        {error && (
          <div role="alert" className="grid gap-3 rounded-md bg-negative/10 p-4 text-sm leading-relaxed">
            <p className="m-0">{describeApiError(error)}</p>
            {blockers.length > 0 && <ul className="m-0 grid list-disc gap-1 pl-5">{blockers.slice(0, SHOWN_REASONS).map(({ id, message }) => <li key={id} className="wrap-anywhere">{message}</li>)}{blockers.length > SHOWN_REASONS && <li>dan {blockers.length - SHOWN_REASONS} transaksi lain</li>}</ul>}
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild><Button variant="ghost" disabled={isPending}>Kembali</Button></DialogClose>
          <OnlineButton variant="destructive" disabled={isPending} onClick={confirm}>{isPending ? "Membatalkan…" : error ? "Coba batalkan lagi" : "Ya, batalkan impor"}</OnlineButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import type { ResolveSyncConflict, SyncConflict } from "@iuno/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/page-header";
import { announce } from "@/components/saved-outcome";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { TransactionDialog } from "@/features/portfolio/transaction-dialog";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError, isOutdated } from "@/lib/api/errors";
import { useIsConnected } from "@/lib/offline/connection";
import { useInstruments } from "@/lib/queries/instruments";
import { useConflicts, useForgetConflict, useResolveConflict } from "@/lib/queries/sync";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { versionsOfTransaction } from "./conflict-parts";
import { describeRefusal } from "./describe-pending";
import { EntryConflictForm } from "./entry-conflict";
import { SYNC_PAGE } from "./sync-address";
import { TransactionConflictForm } from "./transaction-conflict";

/** What a form needs to settle its conflict. `result` tells the user how it ended. */
export type Settling = {
  onChoose: (choice: ResolveSyncConflict, result: string) => void;
  busy: boolean;
  error: string | null;
};

const BACK = { href: SYNC_PAGE, label: "Sinkronisasi" };
const backButton = <Button asChild variant="secondary"><Link href={SYNC_PAGE}>Kembali ke Sinkronisasi</Link></Button>;
const versionOf = ({ server }: SyncConflict) => server?.version ?? null;

/** One thing that was changed in two places, and what the user makes of it. */
export function ConflictPage({ id }: { id: string }) {
  const { data, error, isFetching, refetch } = useConflicts();
  const isConnected = useIsConnected();
  const router = useRouter();
  const instruments = useInstruments().data;
  const resolve = useResolveConflict();
  const forget = useForgetConflict();
  const keyFor = useIdempotencyKey();
  /** Stays on the page until the next page is there. */
  const [settling, setSettling] = useState<SyncConflict | null>(null);
  const [firstVersion, setFirstVersion] = useState<number | null | undefined>(undefined);
  const [isWriting, setIsWriting] = useState(false);
  const conflict = settling ?? data?.items.find((item) => item.id === id);
  if (conflict && firstVersion === undefined) setFirstVersion(versionOf(conflict));

  if (conflict === undefined) {
    if (data !== undefined) return <EmptyState as="h1" icon="check" title="Konflik ini sudah selesai" description="Mungkin kamu sudah memilih versinya di perangkat lain. Tidak ada lagi yang perlu dilakukan di sini." action={backButton} />;
    if (!isConnected) return <EmptyState as="h1" icon="offline" title="Memilih versi butuh koneksi" description="Kedua versinya disimpan di server. Halaman ini terbuka sendiri begitu Iuno tersambung." action={backButton} />;
    if (error !== null) return <ErrorState as="h1" title="Konflik belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
    return <PageSkeleton shape="detail" />;
  }

  async function settle(shown: SyncConflict, choice: ResolveSyncConflict, result: string) {
    setSettling(shown);
    try {
      await resolve.mutateAsync({ conflict: shown, choice, idempotencyKey: keyFor([shown.id, choice]) });
    } catch (reason) {
      setSettling(null);
      throw reason;
    }
    announce({ kind: "success", title: "Konflik selesai", description: result });
    router.push(SYNC_PAGE);
    forget(shown.id);
  }

  const hasChanged = versionOf(conflict) !== firstVersion;
  const others = (data?.total ?? 1) - 1;
  // An answer about another version of the server does not count for this one.
  const key = versionOf(conflict) ?? "deleted";
  const form: Settling = {
    onChoose: (choice, result) => void settle(conflict, choice, result).catch(() => undefined),
    busy: settling !== null,
    // While writing, the dialog says it.
    error: resolve.error === null || isWriting ? null : describeFailure(resolve.error, hasChanged),
  };
  const stopWriting = () => { setIsWriting(false); resolve.reset(); };
  return (
    <div className="grid max-w-[880px] gap-10">
      <PageHeader back={BACK} title={conflict.entity === "transaction" ? "Pilih versi transaksi" : "Pilih versi jurnal"} about={describeConflict(conflict)}>
        {others > 0 && <p className="m-0 text-sm text-muted-foreground">{others} konflik lain menunggu setelah ini.</p>}
      </PageHeader>
      <div role="status" className="empty:hidden">
        {hasChanged && <p className="m-0 max-w-[68ch] rounded-md bg-warning/10 p-4 text-sm leading-relaxed">Versi di server berubah sejak halaman ini dibuka. Perbandingannya sudah diperbarui, jadi pilih lagi.</p>}
      </div>
      {conflict.entity === "transaction"
        ? <TransactionConflictForm key={key} conflict={conflict} onWrite={() => setIsWriting(true)} {...form} />
        : <EntryConflictForm key={key} conflict={conflict} {...form} />}
      {isWriting && conflict.entity === "transaction" && (
        <TransactionDialog
          editing={conflict.server}
          settles={{
            start: (conflict.device ?? versionsOfTransaction(conflict).server)!,
            save: async (data) => {
              await settle(conflict, { choice: "custom", serverVersion: versionOf(conflict), data }, "Versi yang kamu tulis sekarang dipakai.");
              return { at: "server", isMerged: false };
            },
          }}
          instruments={instruments}
          onClose={stopWriting}
          onSaved={stopWriting}
        />
      )}
    </div>
  );
}

function describeFailure(error: Error, hasChanged: boolean): string | null {
  // The page itself says so once the new version is there.
  if (isOutdated(error)) return hasChanged ? null : "Versi di server baru saja berubah. Muat ulang halaman ini kalau perbandingannya belum diperbarui.";
  return describeRefusal(error instanceof IunoApiError ? error.problem?.errors ?? [] : [], error);
}

function describeConflict({ entity, device, server }: SyncConflict): string {
  const [noun, gone] = entity === "transaction" ? ["Transaksi ini", "dibatalkan"] : ["Entri ini", "dihapus"];
  if (device === null && server === null) return `${noun} sudah ${gone} di kedua sisi.`;
  if (device === null) return `${noun} ${gone} di perangkat, tetapi isinya juga diubah dari tempat lain. Sampai kamu memilih, yang dipakai versi server.`;
  if (server === null) return `${noun} diubah di perangkat, tetapi sudah ${gone} dari tempat lain. Sampai kamu memilih, ${entity === "transaction" ? "transaksinya tetap dibatalkan" : "entrinya tetap terhapus"}.`;
  return `${noun} diubah di perangkat dan juga dari tempat lain. Kedua versinya aman. Sampai kamu memilih, yang dipakai versi server.`;
}

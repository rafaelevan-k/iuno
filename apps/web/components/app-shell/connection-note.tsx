"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SYNC_PAGE } from "@/features/sync/sync-address";
import { useIsConnected } from "@/lib/offline/connection";
import { usePending } from "@/lib/offline/pending";
import { replaceCopies, useDataAge, type DataAge } from "@/lib/offline/snapshots";
import { useServiceStatus } from "@/lib/queries/service";
import { cn } from "@/lib/utils";

/** One part can stay behind while the rest works. It is asked for again, but not all the time. */
const REST_MS = 30_000;
/** Closer together than this, they came with the same page. */
const TOGETHER_MS = 2 * 60_000;
const at = (time: number) => <DateTime value={new Date(time).toISOString()} />;

function Age({ from, to }: Pick<DataAge, "from" | "to">) {
  return to - from <= TOGETHER_MS ? <>Ini data per {at(from)}.</> : <>Ini data yang tersimpan antara {at(from)} dan {at(to)}.</>;
}

/** What waits on this device, except on the page that shows all of it. */
function useUnsent() {
  const pending = usePending();
  const isConnected = useIsConnected();
  if (usePathname() === SYNC_PAGE || pending.length === 0) return null;
  const open = pending.filter(({ status }) => status !== "waiting").length;
  if (open > 0) return { needsUser: true, text: `${open} perubahan perlu kamu periksa.` };
  return { needsUser: false, text: `${pending.length} perubahan ${isConnected ? "sedang dikirim" : "menunggu dikirim"}.` };
}

/**
 * Says that Iuno cannot be reached and how old the data on this page is, and
 * brings everything up to date once it can. Stays in sight while scrolling:
 * without it, an old amount looks like a new one. Also says what this device
 * still has to send.
 */
export function ConnectionNote({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const isConnected = useIsConnected();
  const { dataUpdatedAt: answeredAt, refetch } = useServiceStatus();
  const age = useDataAge();
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const ask = () => void refetch();
    window.addEventListener("online", ask);
    window.addEventListener("offline", ask);
    return () => {
      window.removeEventListener("online", ask);
      window.removeEventListener("offline", ask);
    };
  }, [refetch]);
  useEffect(() => { if (answeredAt > 0) void replaceCopies(queryClient, REST_MS); }, [answeredAt, queryClient]);
  useEffect(() => { if (isConnected) void replaceCopies(queryClient); }, [isConnected, queryClient]);

  async function askAgain() {
    setAsking(true);
    if ((await refetch()).isSuccess) await replaceCopies(queryClient);
    setAsking(false);
  }

  const isUpdating = isConnected && age?.isUpdating === true;
  const isBehind = !isConnected || age?.isCopy === true;
  const unsent = useUnsent();
  return (
    <div role="status" className={className}>
      {(isBehind || unsent) && (
        <div className={cn("flex items-center gap-3 rounded-lg border bg-popover py-2 pr-2 pl-4 text-sm shadow-note", isBehind || unsent?.needsUser ? "border-warning/35" : "border-border")}>
          <Icon name={isBehind && !isUpdating ? "offline" : !isBehind && unsent?.needsUser ? "alert" : "sync"} className={cn("size-5 shrink-0", isBehind || unsent?.needsUser ? "text-warning" : "text-iuno-blue-soft")} />
          <p className="m-0 min-w-0 flex-1 py-1 leading-normal">
            {isBehind && (
              <>
                <strong className="font-strong">{!isConnected ? "Iuno belum bisa dihubungi." : isUpdating ? "Terhubung lagi." : "Sebagian data belum bisa diperbarui."}</strong>{" "}
                {isUpdating ? "Memperbarui data…" : age === null ? "Ringkasan, Portofolio, Tujuan, dan rekomendasi terakhirmu tetap bisa dibaca." : <Age {...age} />}{" "}
              </>
            )}
            {unsent && <>{unsent.text} <Link href={SYNC_PAGE} className="font-medium text-iuno-blue-soft underline underline-offset-4 [--touch-min:0]">Lihat</Link></>}
          </p>
          {isBehind && !isUpdating && (
            // The note stays on screen, so on a phone it gives the width to the text.
            <Button variant="ghost" className="shrink-0 text-iuno-blue-soft max-sm:w-11 max-sm:px-0" disabled={asking} onClick={() => void askAgain()}>
              <Icon name="sync" className={cn("sm:hidden", asking && "motion-safe:animate-spin")} />
              <span className="max-sm:sr-only">{asking ? "Mencoba…" : "Coba lagi"}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

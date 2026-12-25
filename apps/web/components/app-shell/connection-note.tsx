"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useIsConnected } from "@/lib/offline/connection";
import { replaceCopies, useDataAge, type DataAge } from "@/lib/offline/snapshots";
import { useServiceStatus } from "@/lib/queries/service";

/** One part can stay behind while the rest works. It is asked for again, but not all the time. */
const REST_MS = 30_000;
/** Closer together than this, they came with the same page. */
const TOGETHER_MS = 2 * 60_000;
const at = (time: number) => <DateTime value={new Date(time).toISOString()} />;

function Age({ from, to }: Pick<DataAge, "from" | "to">) {
  return to - from <= TOGETHER_MS ? <>Ini data per {at(from)}.</> : <>Ini data yang tersimpan antara {at(from)} dan {at(to)}.</>;
}

/**
 * Says that Iuno cannot be reached and how old the data on this page is, and
 * brings everything up to date once it can. Stays in sight while scrolling:
 * without it, an old amount looks like a new one.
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
  return (
    <div role="status" className={className}>
      {(!isConnected || age?.isCopy) && (
        <div className="flex items-center gap-3 rounded-lg border border-warning/35 bg-popover py-2 pr-2 pl-4 text-sm shadow-toast">
          <Icon name={isUpdating ? "sync" : "offline"} className="size-5 shrink-0 text-warning" />
          <p className="m-0 min-w-0 flex-1 py-1 leading-normal">
            <strong className="font-strong">{!isConnected ? "Iuno belum bisa dihubungi." : isUpdating ? "Terhubung lagi." : "Sebagian data belum bisa diperbarui."}</strong>{" "}
            {isUpdating ? "Memperbarui data…" : age === null ? "Ringkasan, Portofolio, Tujuan, dan rekomendasi terakhirmu tetap bisa dibaca." : <Age {...age} />}
          </p>
          {!isUpdating && <Button variant="ghost" className="shrink-0 text-iuno-blue-soft" disabled={asking} onClick={() => void askAgain()}>{asking ? "Mencoba…" : "Coba lagi"}</Button>}
        </div>
      )}
    </div>
  );
}

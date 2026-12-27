"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { useIsConnected } from "@/lib/offline/connection";
import { getPending, watchGone, watchPending } from "@/lib/offline/pending";
import { isPageOpen } from "@/lib/offline/storage";
import { refreshAfter, synchronize } from "@/lib/queries/changes";
import { useAccount } from "@/lib/queries/session";

const FIRST_PAUSE_MS = 2_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

/** Sends now, whenever the user comes back, and whenever the next try is due. Returns how to stop. */
function keepSending(client: QueryClient) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isSending = false;
  let isStopped = false;
  /** How often in a row nothing came of it. */
  let failures = 0;

  function plan() {
    clearTimeout(timer);
    const next = Math.min(...getPending().map(({ retryAt }) => retryAt));
    if (isSending || isStopped || next === Infinity) return;
    const pause = Math.min(FIRST_PAUSE_MS * 2 ** failures, LONGEST_PAUSE_MS);
    timer = setTimeout(() => void send(), Math.max(next - Date.now(), pause));
  }

  async function send() {
    if (isSending || isStopped) return;
    isSending = true;
    const { end, results } = await synchronize(client);
    isSending = false;
    failures = end === "done" ? 0 : failures + 1;
    const saved = results.filter((result) => result.status === "completed");
    const merged = saved.filter(({ outcome }) => outcome === "merged").length;
    if (saved.length > 0) toast.success(`${saved.length} perubahan terkirim`, merged > 0 ? `${merged} di antaranya digabung dengan perubahan dari tempat lain.` : undefined);
    plan();
  }

  const comeBack = () => { if (document.visibilityState === "visible") void send(); };
  document.addEventListener("visibilitychange", comeBack);
  const stopWatching = watchPending(plan);
  void isPageOpen.then(send);
  return () => {
    isStopped = true;
    clearTimeout(timer);
    stopWatching();
    document.removeEventListener("visibilitychange", comeBack);
  };
}

/**
 * Sends what waits on this device as soon as Iuno can be reached. Shows nothing
 * but that it worked.
 */
export function Synchronizer() {
  const client = useQueryClient();
  const isConnected = useIsConnected();
  const accountId = useAccount().data?.id;

  // Also what another tab or the service worker sent.
  useEffect(() => watchGone((gone) => void refreshAfter(client, gone.map(({ operation }) => ({ entity: operation.entity, data: operation.operation === "delete" ? null : operation.data })))), [client]);
  useEffect(() => accountId !== undefined && isConnected ? keepSending(client) : undefined, [client, accountId, isConnected]);
  return null;
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { useIsConnected } from "@/lib/offline/connection";
import { onNoRoom } from "@/lib/offline/storage";
import { loadCopies } from "@/lib/offline/snapshots";

/** The page that was opened comes first. */
const AFTER_MS = 4_000;

/** Makes sure that everything that can be read without a connection is there, whichever page was opened. Shows nothing. */
export function OfflineCopies() {
  const queryClient = useQueryClient();
  const isConnected = useIsConnected();

  useEffect(() => onNoRoom(() => toast.error("Penyimpanan perangkat ini penuh", "Datamu aman di server, tetapi belum bisa dibaca tanpa koneksi. Kosongkan sedikit ruang, lalu buka Iuno lagi.")), []);
  useEffect(() => {
    if (!isConnected) return;
    const stopped = new AbortController();
    const timer = setTimeout(() => void loadCopies(queryClient, stopped.signal), AFTER_MS);
    return () => { clearTimeout(timer); stopped.abort(); };
  }, [isConnected, queryClient]);
  return null;
}

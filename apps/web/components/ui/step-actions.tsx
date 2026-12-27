"use client";

import { Button } from "@/components/ui/button";
import { useIsConnected } from "@/lib/offline/connection";

type StepActionsProps = {
  /** Shown next to the buttons, where the user is looking after pressing one. */
  error?: string | null;
  pending: boolean;
  /** What is saved here waits on this device until Iuno can be reached. */
  savesOffline?: boolean;
  onBack?: (() => void) | undefined;
  /** The button that moves on, and other ways out. */
  children?: React.ReactNode;
};

export function StepActions({ error = null, pending, savesOffline = false, onBack, children }: StepActionsProps) {
  const isConnected = useIsConnected();
  return (
    <div className="grid gap-4 border-t border-border pt-6">
      {!isConnected && (
        <p role="status" className="m-0 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">
          {savesOffline
            ? "Iuno belum bisa dihubungi. Kamu tetap bisa menyimpan: perubahannya menunggu di perangkat ini, lalu dikirim otomatis."
            : "Menyimpan butuh koneksi, dan Iuno belum bisa dihubungi. Isianmu tetap ada selama halaman ini terbuka."}
        </p>
      )}
      {error !== null && <p role="alert" className="m-0 rounded-md bg-negative/10 px-4 py-3 text-sm leading-relaxed">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        {onBack && <Button variant="outline" className="mr-auto" disabled={pending} onClick={onBack}>Kembali</Button>}
        {children}
      </div>
    </div>
  );
}

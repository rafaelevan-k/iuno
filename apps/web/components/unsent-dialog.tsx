import { useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { useSignOut } from "@/lib/auth/use-sign-out";

/** Asks before signing out throws away what only this device has. */
export function UnsentDialog({ signingOut: { unsent, leaving, leaveNow, sendAndLeave, stay } }: { signingOut: ReturnType<typeof useSignOut> }) {
  const [hasTried, setHasTried] = useState(false);
  return (
    <Dialog open={unsent > 0} onOpenChange={(open) => { if (!open && !leaving) { stay(); setHasTried(false); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{unsent} perubahan belum terkirim</DialogTitle>
          <DialogDescription>Perubahan itu hanya ada di perangkat ini. Kalau kamu keluar sekarang, perubahan itu hilang.</DialogDescription>
        </DialogHeader>
        <p role="status" className="m-0 text-sm leading-relaxed text-warning empty:hidden">{hasTried && !leaving ? "Belum semuanya bisa dikirim. Periksa di halaman Sinkronisasi, atau coba lagi setelah tersambung." : null}</p>
        <DialogFooter className="max-sm:flex-col-reverse max-sm:items-stretch">
          <DialogClose asChild><Button variant="ghost" disabled={leaving}>Batal</Button></DialogClose>
          <Button variant="destructive" disabled={leaving} onClick={() => void leaveNow()}>Keluar dan hapus</Button>
          <OnlineButton disabled={leaving} onClick={() => { setHasTried(true); void sendAndLeave(); }}>{leaving ? "Sebentar…" : "Kirim lalu keluar"}</OnlineButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { interceptHistory } from "@/lib/history-guard";
import { useHasUnsavedChanges } from "@/lib/unsaved-changes";

/** Browsers without it are older than two years. There, every step is taken for one back. */
type WithNavigation = { navigation?: { currentEntry: { index: number } | null } };
const placeInHistory = () => (window as WithNavigation).navigation?.currentEntry?.index;

/** Another page of this app, opened in this tab. */
function findDestination(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = (event.target as Element | null)?.closest?.("a[href]");
  if (!(link instanceof HTMLAnchorElement) || link.origin !== window.location.origin || link.hasAttribute("download") || (link.target && link.target !== "_self")) return null;
  const isSamePage = link.pathname === window.location.pathname && link.search === window.location.search;
  return isSamePage ? null : link.pathname + link.search + link.hash;
}

/** Asks before a link, the back button, or closing the tab throws away what was typed. */
export function UnsavedChangesGuard() {
  const hasChanges = useHasUnsavedChanges();
  return hasChanges ? <Guard /> : null;
}

function Guard() {
  const router = useRouter();
  /** What the user was about to do. */
  const [leave, setLeave] = useState<(() => void) | null>(null);

  useEffect(() => {
    const place = placeInHistory();
    /** The history is put back in place, which the page must not notice. */
    let isReturning = false;
    let mayLeave = false;

    const onClose = (event: BeforeUnloadEvent) => { if (!mayLeave) event.preventDefault(); };
    const onClick = (event: MouseEvent) => {
      const destination = findDestination(event);
      if (destination === null) return;
      event.preventDefault();
      event.stopPropagation();
      setLeave(() => () => { mayLeave = true; router.push(destination); });
    };
    // The address has changed by now. Next.js would show the other page, so it is not told.
    const onHistory = (event: PopStateEvent) => {
      if (mayLeave) return;
      const steps = place === undefined ? -1 : (placeInHistory() ?? place - 1) - place;
      if (isReturning) {
        isReturning = false;
        event.stopImmediatePropagation();
        return;
      }
      if (steps === 0) return;
      event.stopImmediatePropagation();
      isReturning = true;
      window.history.go(-steps);
      setLeave(() => () => { mayLeave = true; window.history.go(steps); });
    };

    window.addEventListener("beforeunload", onClose);
    // Before React and Next.js get to see it.
    document.addEventListener("click", onClick, { capture: true });
    const stopIntercepting = interceptHistory(onHistory);
    return () => {
      window.removeEventListener("beforeunload", onClose);
      document.removeEventListener("click", onClick, { capture: true });
      stopIntercepting();
    };
  }, [router]);

  return (
    <Dialog open={leave !== null} onOpenChange={(open) => { if (!open) setLeave(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Perubahanmu belum disimpan</DialogTitle>
          <DialogDescription>Kalau kamu pindah halaman sekarang, isian yang belum disimpan hilang.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="destructive" onClick={() => { leave?.(); setLeave(null); }}>Buang perubahan</Button>
          <Button onClick={() => setLeave(null)}>Tetap di sini</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

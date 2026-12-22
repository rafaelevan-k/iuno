"use client";

import { useEffect } from "react";
import { useAccount } from "@/lib/queries/session";

/**
 * Notices a session that ended, also on pages that load no other data, and
 * again when the user returns to the tab. Shows nothing: the API protects the
 * data, so the page does not have to wait for this.
 */
export function SessionGuard() {
  useAccount();

  useEffect(() => {
    // The back button can bring back a page as it was before signing out.
    const reloadRestored = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener("pageshow", reloadRestored);
    return () => window.removeEventListener("pageshow", reloadRestored);
  }, []);

  return null;
}

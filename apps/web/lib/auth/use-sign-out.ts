import { useState } from "react";
import { forgetEverything } from "@/lib/offline/store";
import { clearCaches } from "@/lib/service-worker";
import { signOut } from "./client";
import { describeAuthError } from "./errors";
import { leaveFor } from "./leave";

export function useSignOut() {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setLeaving(true);
    setError(null);
    try {
      await signOut();
      // The user is signed out by now, whatever the browser does with its storage.
      await Promise.all([forgetEverything(), clearCaches().catch(() => undefined)]);
      leaveFor("/login");
    } catch (failure) {
      setError(`Belum berhasil keluar. ${describeAuthError(failure)}`);
      setLeaving(false);
    }
  }

  return { leave, leaving, error };
}

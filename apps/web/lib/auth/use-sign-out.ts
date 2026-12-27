import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { countUnsent, retryOperations } from "@/lib/offline/queue";
import { forgetEverything } from "@/lib/offline/store";
import { unsubscribeFromPush } from "@/lib/push";
import { synchronize } from "@/lib/queries/changes";
import { clearCaches } from "@/lib/service-worker";
import { signOut } from "./client";
import { describeAuthError } from "./errors";
import { leaveFor } from "./leave";

/**
 * Signing out removes everything from this device. `unsent` is how much of it
 * exists nowhere else: then the user is asked first, see `UnsentDialog`.
 */
export function useSignOut() {
  const client = useQueryClient();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsent, setUnsent] = useState(0);

  async function leaveNow() {
    setLeaving(true);
    setError(null);
    try {
      await signOut();
      // The user is signed out by now, whatever the browser does with its storage.
      await Promise.all([forgetEverything(), clearCaches().catch(() => undefined), unsubscribeFromPush()]);
      leaveFor("/login");
    } catch (failure) {
      setUnsent(0);
      setError(`Belum berhasil keluar. ${describeAuthError(failure)}`);
      setLeaving(false);
    }
  }

  async function leave() {
    const count = await countUnsent();
    if (count > 0) setUnsent(count);
    else await leaveNow();
  }

  /** Leaves only when everything arrived. */
  async function sendAndLeave() {
    setLeaving(true);
    await retryOperations();
    await synchronize(client, { everything: true });
    const left = await countUnsent();
    setUnsent(left);
    if (left === 0) await leaveNow();
    else setLeaving(false);
  }

  return { leave, leaveNow, sendAndLeave, stay: () => setUnsent(0), leaving, error, unsent };
}

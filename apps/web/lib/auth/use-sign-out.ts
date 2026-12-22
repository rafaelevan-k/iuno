import { useState } from "react";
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
      leaveFor("/login");
    } catch (failure) {
      setError(`Belum berhasil keluar. ${describeAuthError(failure)}`);
      setLeaving(false);
    }
  }

  return { leave, leaving, error };
}

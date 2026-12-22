"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth/client";
import { describeAuthError } from "@/lib/auth/errors";
import { leaveFor } from "@/lib/auth/leave";

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setPending(true);
    setError(null);
    try {
      await signOut();
      leaveFor("/login");
    } catch (failure) {
      setError(`Belum berhasil keluar. ${describeAuthError(failure)}`);
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="ghost" className="w-full justify-start px-3" onClick={leave} disabled={pending}>{pending ? "Keluar…" : "Keluar"}</Button>
      {error !== null && <p role="alert" className="mx-3 mt-1 mb-0 text-xs leading-relaxed text-negative">{error}</p>}
    </>
  );
}

import { useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { describeAuthError } from "@/lib/auth/errors";
import { signInAgain } from "@/lib/auth/sign-in-again";

/** For what the API only does shortly after signing in. Comes back to `next`. */
export function SignInAgain({ next, children }: { next: string; children: React.ReactNode }) {
  const [isLeaving, setIsLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function leave() {
    setIsLeaving(true);
    setError(null);
    signInAgain(next).catch((failure: unknown) => { setError(describeAuthError(failure)); setIsLeaving(false); });
  }

  return (
    <div className="grid justify-items-start gap-3 rounded-md bg-iuno-blue/10 px-4 py-4 text-sm leading-relaxed">
      <p className="m-0">{children}</p>
      {error !== null && <p role="alert" className="m-0 text-negative">{error}</p>}
      <OnlineButton variant="secondary" disabled={isLeaving} onClick={leave}>{isLeaving ? "Sebentar…" : "Masuk lagi"}</OnlineButton>
    </div>
  );
}

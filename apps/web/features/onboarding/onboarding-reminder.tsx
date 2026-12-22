import Link from "next/link";
import { Button } from "@/components/ui/button";
import { isOnboardingFinished, useOnboarding } from "@/lib/queries/onboarding";
import { useHydrated } from "@/lib/use-hydrated";

/** The way back to an onboarding that was left halfway, or that needs something again. */
export function OnboardingReminder() {
  const hydrated = useHydrated();
  const { data } = useOnboarding(); // Also loaded by `OnboardingGate`.
  if (!hydrated || data === undefined || isOnboardingFinished(data)) return null;

  const done = data.steps.filter(({ status }) => status === "done").length;
  return (
    <section aria-labelledby="onboarding-reminder" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-iuno-blue-soft/25 bg-iuno-blue/8 px-5 py-4">
      <div className="grid gap-1">
        <h2 id="onboarding-reminder" className="m-0 text-base font-strong">{data.status === "completed" ? "Ada data yang perlu dilengkapi" : "Onboarding belum selesai"}</h2>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">
          {data.status === "in_progress" && `${done} dari ${data.steps.length} langkah selesai. `}
          {data.missing[0]?.message ?? "Tinggal memeriksa dan mengonfirmasi jawabanmu."}
        </p>
      </div>
      <Button asChild variant="secondary"><Link href="/onboarding">Lanjutkan</Link></Button>
    </section>
  );
}

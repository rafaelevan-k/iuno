import type { Onboarding, RiskAssessment } from "@iuno/contracts";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { REASSESSMENT_REASONS } from "@/features/risk-profile/risk-result";
import { FINANCES_PAGE, RISK_PROFILE_PAGE, withReturn } from "@/features/settings/profile-page";

type Field = Onboarding["missing"][number]["field"];

/** Where each of them is filled in. `back` is the form that needs it. */
const REMEDIES: Record<Field, { action: string; page: (back: string) => string }> = {
  privacy_notice: { action: "Baca dan setujui", page: () => "/onboarding" },
  disclaimer: { action: "Baca dan setujui", page: () => "/onboarding" },
  financial_baseline: { action: "Isi kondisi keuangan", page: (back) => withReturn(FINANCES_PAGE, back) },
  risk_assessment: { action: "Nilai profil risiko", page: (back) => withReturn(RISK_PROFILE_PAGE, back) },
  active_goal: { action: "Buka Tujuan", page: () => "/goals" },
};

export type MissingPart = { field: Field; message: string };

/** What keeps the API from accepting a request, all of it at once. */
export function findMissingParts(onboarding: Onboarding, assessment: RiskAssessment | null): MissingPart[] {
  const reasons = assessment?.reassessmentReasons ?? [];
  return [
    ...onboarding.missing.map(({ field, message }) => ({ field, message })),
    ...(reasons.length === 0 ? [] : [{ field: "risk_assessment" as const, message: `Profil risikomu perlu dinilai ulang. ${reasons.map((reason) => REASSESSMENT_REASONS[reason]).join(" ")}` }]),
  ];
}

export function MissingProfile({ parts, back }: { parts: readonly MissingPart[]; back: string }) {
  return (
    <section aria-labelledby="missing-heading" className="grid gap-5 rounded-xl border border-warning/30 bg-warning/5 p-5 sm:p-6">
      <div className="grid gap-2">
        <h2 id="missing-heading" className="m-0 font-display text-2xl font-normal tracking-title">Lengkapi dulu {parts.length} hal ini</h2>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">Tanpa data ini, Iuno tidak bisa menghitung nominal yang aman untukmu.</p>
      </div>
      <ul className="m-0 grid list-none gap-4 p-0">
        {parts.map(({ field, message }) => (
          <li key={field} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border pt-4">
            <p className="m-0 min-w-0 flex-1 basis-60 text-sm leading-relaxed">{message}</p>
            <Button asChild variant="secondary"><Link href={REMEDIES[field].page(back)}>{REMEDIES[field].action}</Link></Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { FinancialBaselineForm } from "@iuno/contracts";
import { Icon } from "@/components/icons";
import { toast } from "@/components/ui/toast";
import { BaselineStep } from "@/features/onboarding/baseline-step";
import { RiskProfile } from "@/features/risk-profile/risk-profile";
import type { RiskAnswers } from "@/features/risk-profile/risk-questionnaire";
import { safeNext } from "@/lib/auth/redirect";

const SETTINGS_PAGE = "/settings";
export const FINANCES_PAGE = `${SETTINGS_PAGE}/finances`;
export const RISK_PROFILE_PAGE = `${SETTINGS_PAGE}/risk-profile`;

/** Opens one of the pages below, which then leads back to `next`. */
export const withReturn = (page: string, next: string) => `${page}?${new URLSearchParams({ next })}`;

function useReturn() {
  const next = useSearchParams().get("next");
  return next === null ? SETTINGS_PAGE : safeNext(next);
}

function ProfilePage({ title, description, back, children }: { title: string; description: string; back: string; children: React.ReactNode }) {
  return (
    <div className="grid max-w-[760px] gap-8">
      <header className="grid gap-3">
        <Link href={back} className="inline-flex min-h-touch items-center gap-2 justify-self-start text-sm text-iuno-blue-soft underline-offset-4 hover:underline"><Icon name="chevron" className="size-4 rotate-180" />Kembali</Link>
        <h1 className="m-0 font-display text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-display">{title}</h1>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">{description}</p>
      </header>
      {children}
    </div>
  );
}

export function FinancesPage() {
  const router = useRouter();
  const back = useReturn();
  const [draft, setDraft] = useState<FinancialBaselineForm>();
  return (
    <ProfilePage back={back} title="Kondisi keuangan" description="Setiap perubahan menjadi versi baru, jadi riwayatnya tetap utuh. Rekomendasi berikutnya memakai versi terbaru.">
      <BaselineStep draft={draft} onLeave={setDraft} pending={false} error={null} onBack={undefined} onSaved={() => { toast.success("Kondisi keuangan tersimpan"); router.push(back); }} />
    </ProfilePage>
  );
}

export function RiskProfilePage() {
  const router = useRouter();
  const back = useReturn();
  const [answers, setAnswers] = useState<RiskAnswers>();
  return (
    <ProfilePage back={back} title="Profil risiko" description="Kemampuan menanggung rugi dan kenyamananmu terhadap rugi dinilai terpisah. Yang paling rendah menjadi batas.">
      <RiskProfile answers={answers} onAnswersChange={setAnswers} onContinue={() => router.push(back)} />
    </ProfilePage>
  );
}

"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { FinancialBaselineForm } from "@iuno/contracts";
import { PageHeader } from "@/components/page-header";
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
    <div className="grid gap-10">
      <PageHeader back={{ href: back, label: "Kembali" }} title={title} about={description} />
      <div className="grid max-w-[760px] gap-8">{children}</div>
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

"use client";

import type { FinancialBaseline, FinancialBaselineForm, RiskAssessment } from "@iuno/contracts";
import { RiskDimensionSchema } from "@iuno/contracts";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Figure } from "@/components/data/figure";
import { Money } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { BASELINE_SECTIONS, BaselineStep } from "@/features/onboarding/baseline-step";
import { DIMENSIONS } from "@/features/risk-profile/dimensions";
import { RiskProfile } from "@/features/risk-profile/risk-profile";
import type { RiskAnswers } from "@/features/risk-profile/risk-questionnaire";
import { describeApiError } from "@/lib/api/errors";
import { safeNext } from "@/lib/auth/redirect";
import { formatDate } from "@/lib/format";
import { useBaselineHistory, useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useRiskAssessment, useRiskHistory } from "@/lib/queries/risk-profile";
import { SETTINGS_PAGE } from "@/lib/settings-address";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { VersionHistory, type Change } from "./version-history";

export const FINANCES_PAGE = `${SETTINGS_PAGE}/finances`;
export const RISK_PROFILE_PAGE = `${SETTINGS_PAGE}/risk-profile`;

/** Opens one of the pages below, which then leads back to `next`. */
export const withReturn = (page: string, next: string) => `${page}?${new URLSearchParams({ next })}`;

/** `isElsewhere` when the user came from something else that needs the change. */
function useReturn() {
  const next = useSearchParams().get("next");
  return { back: next === null ? SETTINGS_PAGE : safeNext(next), isElsewhere: next !== null };
}

function ProfilePage({ title, description, back, children }: { title: string; description: string; back: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: back, label: "Kembali" }} title={title} about={description} />
      <div className="grid max-w-[760px] gap-12">{children}</div>
    </div>
  );
}

const AMOUNTS = BASELINE_SECTIONS.flatMap(({ fields }) => fields.map(({ name, label }) => ({ name, label })));
const amount = (value: string) => <Money value={value} />;

const compareBaselines = (item: FinancialBaseline, previous: FinancialBaseline | undefined): Change[] =>
  AMOUNTS.flatMap(({ name, label }) => previous?.[name] === item[name] ? [] : [{ name: label, before: previous && amount(previous[name]), after: amount(item[name]) }]);

export function FinancesPage() {
  const router = useRouter();
  const { back, isElsewhere } = useReturn();
  const { data, error, isFetching, refetch } = useFinancialBaseline();
  const [draft, setDraft] = useState<FinancialBaselineForm>();
  // Whoever comes from elsewhere is here to change something.
  const [isEditing, setIsEditing] = useState(isElsewhere);
  const focus = useFocusAfterRender();
  const showForm = isEditing || data === null;
  const close = () => { setIsEditing(false); focus(() => document.getElementById("finances-now")); };

  function finish() {
    toast.success("Kondisi keuangan tersimpan");
    if (isElsewhere) router.push(back);
    else close();
  }

  return (
    <ProfilePage back={back} title="Kondisi keuangan" description="Setiap perubahan menjadi versi baru, jadi riwayatnya tetap utuh. Rekomendasi berikutnya memakai versi terbaru.">
      {showForm
        ? <BaselineStep draft={draft} onLeave={setDraft} pending={false} error={null} onBack={isElsewhere || data === null ? undefined : close} onSaved={finish} submitLabel={isElsewhere ? undefined : "Simpan versi baru"} />
        : data === undefined
          ? error
            ? <ErrorState title="Kondisi keuangan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
            : <div role="status" aria-busy="true"><span className="sr-only">Memuat kondisi keuangan…</span><Skeleton className="h-96 rounded-xl" /></div>
          : <>
            <CurrentBaseline baseline={data} onChange={() => setIsEditing(true)} />
            <BaselineHistory />
          </>}
    </ProfilePage>
  );
}

function CurrentBaseline({ baseline, onChange }: { baseline: FinancialBaseline; onChange: () => void }) {
  return (
    <section aria-labelledby="finances-now" className="grid gap-7 rounded-xl bg-card p-5 shadow-lit sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <h2 id="finances-now" tabIndex={-1} className="m-0 scroll-mt-32 text-section font-strong tracking-title outline-none">Yang berlaku sekarang</h2>
          <p className="m-0 text-sm text-muted-foreground">Versi {baseline.version}, sejak {formatDate(baseline.effectiveFrom)}</p>
        </div>
        <OnlineButton onClick={onChange}>Perbarui</OnlineButton>
      </div>
      {BASELINE_SECTIONS.map(({ title, fields }) => (
        <div key={title} className="grid gap-4">
          <h3 className="m-0 text-sm font-strong">{title}</h3>
          <dl className="m-0 grid gap-5 xs:grid-cols-2 sm:grid-cols-3">
            {fields.map(({ name, label }) => <Figure key={name} term={label} note={name === "emergencyFundTarget" && baseline.emergencyFundTargetIsDefault ? "Dihitung otomatis dari pengeluaranmu" : undefined}>{amount(baseline[name])}</Figure>)}
          </dl>
        </div>
      ))}
      {baseline.warnings.map(({ code, message }) => <p key={code} className="m-0 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">{message}</p>)}
    </section>
  );
}

/** Asks only once the form is out of the way, so what it shows includes what was just saved. */
const BaselineHistory = () => <VersionHistory query={useBaselineHistory()} compare={compareBaselines} />;

const compareAssessments = (item: RiskAssessment, previous: RiskAssessment | undefined): Change[] => [
  { name: "Batas risiko", of: ({ riskLimitScore }: RiskAssessment) => riskLimitScore },
  ...RiskDimensionSchema.options.map((dimension) => ({ name: DIMENSIONS[dimension].label, of: ({ scores }: RiskAssessment) => scores[dimension] })),
].flatMap(({ name, of }) => previous !== undefined && of(previous) === of(item) ? [] : [{ name, before: previous && of(previous), after: `${of(item)} dari 100` }]);

export function RiskProfilePage() {
  const router = useRouter();
  const { back, isElsewhere } = useReturn();
  const { data } = useRiskAssessment();
  const [answers, setAnswers] = useState<RiskAnswers>();
  return (
    <ProfilePage back={back} title="Profil risiko" description="Kemampuan menanggung rugi dan kenyamananmu terhadap rugi dinilai terpisah. Yang paling rendah menjadi batas.">
      <RiskProfile answers={answers} onAnswersChange={setAnswers} {...(isElsewhere ? { onContinue: () => router.push(back) } : {})} />
      {data != null && answers === undefined && <RiskHistory />}
    </ProfilePage>
  );
}

const RiskHistory = () => <VersionHistory query={useRiskHistory()} compare={compareAssessments} />;

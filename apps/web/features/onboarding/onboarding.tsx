"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FinancialBaselineForm, Onboarding as OnboardingProgress } from "@iuno/contracts";
import { Icon } from "@/components/icons";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RiskProfile } from "@/features/risk-profile/risk-profile";
import type { RiskAnswers } from "@/features/risk-profile/risk-questionnaire";
import type { OnboardingStep } from "@/lib/api/onboarding";
import { describeApiError } from "@/lib/api/errors";
import { HOME } from "@/lib/auth/redirect";
import { useSignOut } from "@/lib/auth/use-sign-out";
import type { LegalDocuments } from "@/lib/legal-documents";
import { isOnboardingFinished, useGoToStep, useOnboarding } from "@/lib/queries/onboarding";
import { cn } from "@/lib/utils";
import { BaselineStep } from "./baseline-step";
import { ConfirmationStep } from "./confirmation-step";
import { ConsentStep } from "./consent-step";
import { GoalsStep, type OpenGoalForm } from "./goals-step";
import { PortfolioStep } from "./portfolio-step";
import { STEP_TEXT } from "./steps";

export function Onboarding({ documents }: { documents: LegalDocuments }) {
  const router = useRouter();
  const { data, error, isFetching, refetch } = useOnboarding();
  const finished = data !== undefined && isOnboardingFinished(data);

  useEffect(() => { if (finished) router.replace(HOME); }, [finished, router]);

  return (
    <main className="grid min-h-dvh bg-background text-foreground lg:grid-cols-[minmax(260px,0.6fr)_minmax(0,1.4fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between border-r border-border bg-on-moon bg-[radial-gradient(circle_at_20%_35%,rgba(75,141,255,0.24),transparent_21rem)] px-10 py-10 lg:flex">
        <Brand />
        <p className="m-0 max-w-[420px] font-display text-5xl leading-none tracking-display">Kenali batas aman sebelum mencari peluang.</p>
        <p className="m-0 max-w-[380px] text-sm leading-relaxed text-muted-foreground">Setiap langkah tersimpan di akunmu. Kamu bisa berhenti kapan saja dan melanjutkan dari perangkat lain.</p>
      </aside>

      <div className="grid min-w-0 content-start gap-8 px-5 py-6 sm:px-10 lg:py-10 xl:px-16">
        <TopBar />
        {data === undefined
          ? error
            ? <ErrorState as="h1" title="Onboarding belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
            : <StepSkeleton />
          : finished ? <StepSkeleton /> : <Steps onboarding={data} documents={documents} />}
      </div>
    </main>
  );
}

function Steps({ onboarding, documents }: { onboarding: OnboardingProgress; documents: LegalDocuments }) {
  const goToStep = useGoToStep();
  // Kept here, so a change from another tab does not take away a half-filled form.
  const [chosen, setChosen] = useState(onboarding.currentStep);
  const [baselineDraft, setBaselineDraft] = useState<FinancialBaselineForm>();
  const [riskAnswers, setRiskAnswers] = useState<RiskAnswers>();
  const [goalForm, setGoalForm] = useState<OpenGoalForm>();
  const statusOf = (step: OnboardingStep) => onboarding.steps.find(({ id }) => id === step)?.status ?? "locked";
  const current = statusOf(chosen) === "locked" ? onboarding.currentStep : chosen;

  const ids = onboarding.steps.map(({ id }) => id);
  const index = ids.indexOf(current);
  const previous = ids[index - 1];
  const next = ids[index + 1];
  const goTo = (step: OnboardingStep) => goToStep.mutate(step, { onSuccess: (saved) => setChosen(saved.currentStep) });

  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(current);
  useEffect(() => {
    if (shown.current === current) return; // The page has only just opened.
    shown.current = current;
    heading.current?.focus();
  }, [current]);

  const { title, description } = STEP_TEXT[current];
  const navigation = {
    pending: goToStep.isPending,
    error: goToStep.error === null ? null : describeApiError(goToStep.error),
    onBack: previous && (() => goTo(previous)),
  };
  // After saving, the next step is open while `onboarding` may not know it yet; the API checks it.
  const goToNext = () => { if (next) goTo(next); };
  const later = <Button asChild variant="ghost"><Link href={HOME}>Lanjut nanti</Link></Button>;

  return (
    <>
      <StepList onboarding={onboarding} current={current} disabled={goToStep.isPending} onSelect={goTo} />
      <section aria-labelledby="step-heading" className="grid w-full max-w-[720px] gap-7 justify-self-center">
        <div className="grid gap-3">
          {/* Stays in place between steps, so screen readers announce the new number. */}
          <p role="status" className="m-0 text-sm font-strong text-iuno-blue-soft">Langkah {index + 1} dari {ids.length}</p>
          <h1 id="step-heading" ref={heading} tabIndex={-1} className="m-0 scroll-mt-32 font-display text-4xl leading-tight font-normal tracking-display outline-none">{title}</h1>
          <p className="m-0 max-w-[600px] text-sm leading-relaxed text-muted-foreground">{description}</p>
        </div>
        {current === "consent"
          ? <ConsentStep documents={documents} onSaved={(saved) => setChosen(saved.currentStep)} />
          : current === "baseline"
            ? <BaselineStep {...navigation} draft={baselineDraft} onLeave={setBaselineDraft} onSaved={goToNext} secondaryAction={later} />
            : current === "risk_profile"
              ? <RiskProfile {...navigation} answers={riskAnswers} onAnswersChange={setRiskAnswers} onContinue={goToNext} secondaryAction={later} />
              : current === "goals"
                ? <GoalsStep {...navigation} opened={goalForm} onOpenedChange={setGoalForm} onContinue={goToNext} />
                : current === "portfolio"
                  ? <PortfolioStep {...navigation} onContinue={goToNext} />
                  : <ConfirmationStep {...navigation} onEdit={goTo} />}
      </section>
    </>
  );
}

function StepList({ onboarding, current, disabled, onSelect }: { onboarding: OnboardingProgress; current: OnboardingStep; disabled: boolean; onSelect: (step: OnboardingStep) => void }) {
  return (
    <nav aria-label="Langkah onboarding" className="flex justify-center">
      <ol className="m-0 flex list-none items-center gap-1 p-0 2xl:gap-3">
        {onboarding.steps.map(({ id, status }, index) => {
          const active = id === current;
          return (
            <li key={id}>
              <button
                type="button"
                data-slot="step"
                disabled={status === "locked" || (disabled && !active)}
                aria-current={active ? "step" : undefined}
                onClick={() => { if (!active) onSelect(id); }}
                className={cn(
                  "flex min-h-touch min-w-touch cursor-pointer items-center justify-center gap-2 rounded-md bg-transparent px-1 text-xs text-muted-foreground transition-colors enabled:hover:text-foreground disabled:cursor-not-allowed",
                  active && "font-strong text-foreground",
                )}
              >
                <span aria-hidden="true" className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full border border-input text-xs",
                  status === "done" && "border-iuno-blue-soft/50 text-iuno-blue-soft",
                  status === "locked" && "border-dashed",
                  active && "border-iuno-blue-soft bg-iuno-blue-soft text-on-moon",
                )}>
                  {status === "done" && !active ? <Icon name="check" className="size-3.5" /> : index + 1}
                </span>
                <span className="sr-only 2xl:not-sr-only">{STEP_TEXT[id].label}</span>
                {status !== "open" && <span className="sr-only">{status === "done" ? ", selesai" : ", terkunci"}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function TopBar() {
  const { leave, leaving, error } = useSignOut();
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-4 lg:justify-end">
        <div className="lg:hidden"><Brand /></div>
        <Button variant="ghost" className="-mr-4" disabled={leaving} onClick={() => void leave()}>{leaving ? "Keluar…" : "Keluar"}</Button>
      </div>
      {error !== null && <p role="alert" className="m-0 text-sm text-negative">{error}</p>}
    </div>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex w-max items-center gap-2.5 text-foreground no-underline" aria-label="Iuno, halaman depan">
      <span aria-hidden="true" className="relative size-8 overflow-hidden rounded-full bg-moon after:absolute after:-top-1.5 after:-right-2.5 after:size-8 after:rounded-full after:bg-on-moon" />
      <strong className="text-xl tracking-title">Iuno</strong>
    </Link>
  );
}

function StepSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid w-full max-w-[720px] gap-6 justify-self-center">
      <span className="sr-only">Memuat onboarding…</span>
      <Skeleton className="h-11 w-72 max-w-full justify-self-center" />
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-11 w-96 max-w-full" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

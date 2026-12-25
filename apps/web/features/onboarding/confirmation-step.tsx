"use client";

import { RiskDimensionSchema, type Consent, type ConsentList, type FinancialBaseline, type Goal, type RiskAssessment, type RiskQuestionnaire } from "@iuno/contracts";
import { useId } from "react";
import { Figure } from "@/components/data/figure";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StepActions } from "@/components/ui/step-actions";
import { GoalCard } from "@/features/goals/goal-card";
import { DIMENSIONS } from "@/features/risk-profile/dimensions";
import { describeApiError } from "@/lib/api/errors";
import type { OnboardingStep } from "@/lib/api/onboarding";
import { formatDate } from "@/lib/format";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useGoals } from "@/lib/queries/goals";
import { useCompleteOnboarding, useConsents } from "@/lib/queries/onboarding";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { useRiskAssessment, useRiskQuestionnaire } from "@/lib/queries/risk-profile";
import { PortfolioFigures } from "./portfolio-step";

type ConfirmationStepProps = {
  pending: boolean;
  error: string | null;
  onBack: (() => void) | undefined;
  onEdit: (step: OnboardingStep) => void;
};

/** Everything that was answered. Only what is on screen can be confirmed. */
export function ConfirmationStep({ pending, error, onBack, onEdit }: ConfirmationStepProps) {
  const consents = useConsents();
  const baseline = useFinancialBaseline();
  const questionnaire = useRiskQuestionnaire();
  const assessment = useRiskAssessment();
  const goals = useGoals();
  const portfolio = usePortfolioSummary();
  const complete = useCompleteOnboarding();

  if (!consents.data || !baseline.data || !questionnaire.data || !assessment.data || !goals.data || !portfolio.data) {
    const unloaded = [consents, baseline, questionnaire, assessment, goals, portfolio].filter((query) => query.data == null);
    const failure = unloaded.find((query) => query.isError)?.error;
    // An answer that is missing although this step is open: it was read before it was on record.
    const isBehind = failure === undefined && unloaded.every((query) => !query.isFetching);
    return (
      <>
        {failure || isBehind
          ? <ErrorState title="Jawabanmu belum dapat dimuat" description={failure ? describeApiError(failure) : "Sebagian jawaban belum ditemukan."} retrying={unloaded.some((query) => query.isFetching)} onRetry={() => { for (const query of unloaded) void query.refetch(); }} />
          : <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat jawabanmu…</span><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>}
        <StepActions pending={pending} error={error} onBack={onBack} />
      </>
    );
  }

  const busy = pending || complete.isPending;
  const edit = { disabled: busy, onEdit };
  return (
    <div className="grid gap-6">
      <Review title="Persetujuan" step="consent" {...edit}><ConsentReview consents={consents.data} /></Review>
      <Review title="Kondisi keuangan" step="baseline" {...edit}><BaselineReview baseline={baseline.data} /></Review>
      <Review title="Profil risiko" step="risk_profile" {...edit}><RiskReview assessment={assessment.data} questionnaire={questionnaire.data} /></Review>
      <Review title="Tujuan" step="goals" {...edit}><GoalsReview goals={goals.data} /></Review>
      <Review title="Portofolio awal" step="portfolio" {...edit}>
        {portfolio.data.transactionCount === 0
          ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada transaksi yang dicatat. Kamu bisa menambahkannya kapan saja di halaman Portofolio.</p>
          : <PortfolioFigures summary={portfolio.data} />}
      </Review>
      <StepActions pending={busy} error={complete.error ? describeApiError(complete.error) : error} onBack={onBack}>
        <OnlineButton size="lg" disabled={busy} onClick={() => complete.mutate()}>{busy ? "Menyimpan…" : "Selesai dan buka Dashboard"}</OnlineButton>
      </StepActions>
    </div>
  );
}

function Review({ title, step, disabled, onEdit, children }: { title: string; step: OnboardingStep; disabled: boolean; onEdit: (step: OnboardingStep) => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-5 rounded-xl bg-card p-5 shadow-lit sm:p-7">
      <div className="flex items-center justify-between gap-4">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        <Button variant="link" className="-mr-4" disabled={disabled} aria-label={`Ubah ${title.toLowerCase()}`} onClick={() => onEdit(step)}>Ubah</Button>
      </div>
      {children}
    </section>
  );
}

/** One answer per row. */
function Answers({ rows }: { rows: { term: string; value: React.ReactNode }[] }) {
  return (
    <dl className="m-0 grid text-sm">
      {rows.map(({ term, value }) => (
        <div key={term} className="grid gap-1 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 sm:grid-cols-2 sm:gap-6">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="m-0 wrap-anywhere sm:text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConsentReview({ consents }: { consents: ConsentList }) {
  const describe = (type: Consent["type"], provider: string | null, refused: string) => {
    const consent = consents.items.find((item) => item.type === type && item.provider === provider);
    return consent?.status === "granted" ? `Disetujui ${formatDate(consent.recordedAt)}` : refused;
  };
  return (
    <Answers rows={[
      { term: "Pemberitahuan privasi", value: describe("privacy_notice", null, "Belum disetujui") },
      { term: "Batasan Iuno", value: describe("disclaimer", null, "Belum disetujui") },
      { term: `Penjelasan dari AI oleh ${consents.aiProvider.name}`, value: describe("ai_processing", consents.aiProvider.id, "Tidak diizinkan") },
    ]} />
  );
}

function BaselineReview({ baseline }: { baseline: FinancialBaseline }) {
  return (
    <>
      <Answers rows={[
        { term: "Pemasukan per bulan", value: <Money value={baseline.monthlyIncome} /> },
        { term: "Pengeluaran per bulan", value: <Money value={baseline.monthlyExpenses} /> },
        { term: "Total utang", value: <Money value={baseline.totalDebt} /> },
        { term: "Dana darurat saat ini", value: <Money value={baseline.emergencyFundCurrent} /> },
        { term: "Target dana darurat", value: <><Money value={baseline.emergencyFundTarget} />{baseline.emergencyFundTargetIsDefault && " (dihitung Iuno)"}</> },
        { term: "Budget investasi per bulan", value: <Money value={baseline.investableBudget} /> },
        { term: "Kebutuhan likuiditas", value: <Money value={baseline.liquidityNeed} /> },
        { term: "Berlaku sejak", value: formatDate(baseline.effectiveFrom) },
      ]} />
      {baseline.warnings.map(({ code, message }) => (
        <p key={code} className="m-0 flex items-start gap-3 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" />{message}</p>
      ))}
    </>
  );
}

function RiskReview({ assessment, questionnaire }: { assessment: RiskAssessment; questionnaire: RiskQuestionnaire }) {
  // Another version of the questionnaire may word the options differently.
  const answers = assessment.questionnaireVersion !== questionnaire.version ? [] : questionnaire.questions.flatMap(({ id, prompt, options }) => {
    const option = options.find((candidate) => candidate.id === assessment.answers[id]);
    return option ? [{ term: prompt, value: option.label }] : [];
  });
  return (
    <>
      <dl className="m-0 grid gap-5 sm:grid-cols-2">
        <Figure term="Batas risiko">{assessment.riskLimitScore} dari 100</Figure>
        <Figure term="Tingkat risiko instrumen paling tinggi">{assessment.maxInstrumentRiskLevel} dari 7</Figure>
      </dl>
      <Answers rows={RiskDimensionSchema.options.map((dimension) => ({ term: DIMENSIONS[dimension].label, value: `${assessment.scores[dimension]} dari 100` }))} />
      {answers.length > 0 && (
        <details className="border-t border-border pt-2 text-sm">
          <summary className="flex min-h-touch cursor-pointer items-center text-iuno-blue-soft">Lihat {answers.length} jawabanmu</summary>
          <div className="pt-3"><Answers rows={answers} /></div>
        </details>
      )}
    </>
  );
}

const GoalsReview = ({ goals }: { goals: Goal[] }) => goals.map((goal) => <GoalCard key={goal.id} goal={goal} />);

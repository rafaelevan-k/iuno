"use client";

import type { RiskAssessment, RiskQuestionnaire } from "@iuno/contracts";
import { useState } from "react";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StepActions } from "@/components/ui/step-actions";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError, isOutdated } from "@/lib/api/errors";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useRiskAssessment, useRiskQuestionnaire, useSaveRiskAssessment } from "@/lib/queries/risk-profile";
import { useUnsavedChanges } from "@/lib/unsaved-changes";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { answersIn, RiskQuestionnaireForm, type RiskAnswers } from "./risk-questionnaire";
import { RiskResult } from "./risk-result";

type RiskProfileProps = {
  /**
   * What is being answered; `undefined` shows the result when there is one.
   * The page keeps it, so the answers survive when this leaves the screen.
   */
  answers: RiskAnswers | undefined;
  onAnswersChange: (answers: RiskAnswers | undefined) => void;
  pending?: boolean;
  error?: string | null;
  onBack?: (() => void) | undefined;
  /** Adds a button under the result. */
  onContinue?: () => void;
  secondaryAction?: React.ReactNode;
};

/** The questionnaire until there is a result, then the result with a way to answer again. */
export function RiskProfile(props: RiskProfileProps) {
  const questionnaire = useRiskQuestionnaire();
  const assessment = useRiskAssessment();
  if (questionnaire.data === undefined || assessment.data === undefined) {
    const error = questionnaire.error ?? assessment.error;
    return error
      ? <ErrorState title="Profil risiko belum dapat dimuat" description={describeApiError(error)} retrying={questionnaire.isFetching || assessment.isFetching} onRetry={() => { for (const query of [questionnaire, assessment]) if (query.data === undefined) void query.refetch(); }} />
      : <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat profil risiko…</span><Skeleton className="h-96 rounded-xl" /></div>;
  }
  return (
    <LoadedRiskProfile
      {...props}
      questionnaire={questionnaire.data}
      current={assessment.data}
      onReloadQuestionnaire={() => void questionnaire.refetch()}
      onReload={async () => (await assessment.refetch()).data}
    />
  );
}

type LoadedRiskProfileProps = RiskProfileProps & {
  questionnaire: RiskQuestionnaire;
  current: RiskAssessment | null;
  onReloadQuestionnaire: () => void;
  onReload: () => Promise<RiskAssessment | null | undefined>;
};

function LoadedRiskProfile({ answers, onAnswersChange, pending = false, error = null, onBack, onContinue, secondaryAction, questionnaire, current, onReloadQuestionnaire, onReload }: LoadedRiskProfileProps) {
  const save = useSaveRiskAssessment();
  const { data: baseline } = useFinancialBaseline();
  const keyFor = useIdempotencyKey();
  // The version that the answers started from. A newer one from elsewhere must not be replaced unnoticed.
  const [basis, setBasis] = useState(current);
  const [switched, setSwitched] = useState(false);
  useUnsavedChanges(answers !== undefined && questionnaire.questions.some(({ id }) => answers[id] !== undefined && answers[id] !== basis?.answers[id]));

  function show(next: RiskAnswers | undefined) {
    save.reset();
    setSwitched(true);
    onAnswersChange(next);
  }

  function submit(complete: RiskAnswers) {
    const isOnRecord = basis !== null
      && basis.questionnaireVersion === questionnaire.version
      && basis.reassessmentReasons.length === 0
      && questionnaire.questions.every(({ id }) => basis.answers[id] === complete[id]);
    if (isOnRecord) return show(undefined);

    const input = { questionnaireVersion: questionnaire.version, answers: complete };
    const version = basis?.version ?? 0;
    save.mutate({ input, version, idempotencyKey: keyFor([version, input]) }, {
      onSuccess: (saved) => {
        setBasis(saved);
        show(undefined);
      },
      onError: (failure) => {
        if (isRejected(failure)) onReloadQuestionnaire();
        if (isOutdated(failure)) void onReload().then((latest) => { if (latest !== undefined) setBasis(latest); });
      },
    });
  }

  if (current === null || answers !== undefined) {
    return (
      <RiskQuestionnaireForm
        questionnaire={questionnaire}
        answers={answers ?? {}}
        onChange={onAnswersChange}
        monthlyBudget={baseline?.investableBudget ?? null}
        pending={pending || save.isPending}
        error={save.error ? describeSaveError(save.error) : error}
        focusTitle={switched}
        onBack={current === null ? onBack : () => show(undefined)}
        onComplete={submit}
        secondaryAction={secondaryAction}
      />
    );
  }
  return (
    <>
      <RiskResult assessment={current} focusTitle={switched} />
      <StepActions pending={pending} error={error} onBack={onBack}>
        <Button variant="secondary" disabled={pending} onClick={() => { setBasis(current); show(current.questionnaireVersion === questionnaire.version ? answersIn(questionnaire, current.answers) : {}); }}>Ubah jawaban</Button>
        {onContinue && <Button size="lg" disabled={pending} onClick={onContinue}>{pending ? "Menyimpan…" : "Lanjutkan"}</Button>}
      </StepActions>
    </>
  );
}

/** Every question was answered, so the questionnaire itself must be another one by now. */
const isRejected = (error: unknown) => error instanceof IunoApiError && error.code === "VALIDATION_ERROR";

function describeSaveError(error: unknown) {
  if (isRejected(error)) return "Kuesionernya sudah diperbarui, jadi jawaban ini belum disimpan. Periksa lagi jawabanmu, lalu kirim ulang.";
  if (isOutdated(error)) return "Profil risikomu sudah dinilai dari tempat lain, jadi jawaban ini belum disimpan. Kirim lagi kalau jawaban ini yang benar.";
  return describeApiError(error);
}

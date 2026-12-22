"use client";

import type { Goal } from "@iuno/contracts";
import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StepActions } from "@/components/ui/step-actions";
import { GoalCard } from "@/features/goals/goal-card";
import { GoalForm, type GoalDraft } from "@/features/goals/goal-form";
import { describeApiError } from "@/lib/api/errors";
import { HOME } from "@/lib/auth/redirect";
import { useGoals } from "@/lib/queries/goals";

/** The form on screen. `null` is closed; `undefined` opens it when there are no goals yet. */
export type OpenGoalForm = { goal: Goal | null; draft?: GoalDraft } | null | undefined;

type GoalsStepProps = {
  /** The page keeps it, so what was typed survives a look at another step. */
  opened: OpenGoalForm;
  onOpenedChange: React.Dispatch<React.SetStateAction<OpenGoalForm>>;
  pending: boolean;
  error: string | null;
  onBack: (() => void) | undefined;
  onContinue: () => void;
};

export function GoalsStep(props: GoalsStepProps) {
  const { data, error, isFetching, refetch } = useGoals();
  if (data === undefined) {
    return error
      ? <ErrorState title="Tujuan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
      : <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat tujuan…</span><Skeleton className="h-96 rounded-xl" /></div>;
  }
  return <LoadedGoalsStep {...props} goals={data} onReload={async () => { const { data: latest, isError } = await refetch(); return isError ? undefined : latest; }} />;
}

function LoadedGoalsStep({ opened, onOpenedChange, pending, error, onBack, onContinue, goals, onReload }: GoalsStepProps & { goals: Goal[]; onReload: () => Promise<Goal[] | undefined> }) {
  const form = opened ?? (goals.length === 0 ? { goal: null } : null);
  const keepDraft = useCallback(
    (goal: Goal | null, draft: GoalDraft) => onOpenedChange((current) => current === null ? null : { goal, draft }),
    [onOpenedChange],
  );

  // The button that was pressed is gone, so the focus moves to the title of what replaced it.
  const container = useRef<HTMLDivElement>(null);
  const view = form === null ? "list" : "form";
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return; // The step has only just opened.
    shown.current = view;
    container.current?.querySelector<HTMLElement>("[data-slot=goal-title]")?.focus();
  }, [view]);

  const later = <Button asChild variant="ghost"><Link href={HOME}>Lanjut nanti</Link></Button>;
  const hasActive = goals.some(({ status }) => status === "active");
  return (
    <div ref={container} className="grid gap-6">
      {form !== null ? (
        <GoalForm
          goal={form.goal}
          draft={form.draft}
          defaultPriority={goals.length + 1}
          pending={pending}
          error={error}
          onLeave={keepDraft}
          onSaved={() => onOpenedChange(null)}
          onReload={async (id) => { const latest = await onReload(); return latest && (latest.find((goal) => goal.id === id) ?? null); }}
          onBack={goals.length === 0 ? onBack : undefined}
          secondaryAction={goals.length === 0 ? later : <Button variant="ghost" disabled={pending} onClick={() => onOpenedChange(null)}>Batal</Button>}
        />
      ) : (
        <>
          <section aria-labelledby="goal-list" className="grid gap-4">
            <h2 id="goal-list" data-slot="goal-title" tabIndex={-1} className="m-0 scroll-mt-32 font-display text-2xl font-normal tracking-title outline-none">Tujuanmu</h2>
            {goals.map((goal) => (
              <GoalCard key={goal.id} goal={goal} action={<Button variant="secondary" disabled={pending} aria-label={`Ubah ${goal.name}`} onClick={() => onOpenedChange({ goal })}>Ubah</Button>} />
            ))}
            <Button variant="outline" className="justify-self-start" disabled={pending} onClick={() => onOpenedChange({ goal: null })}><Icon name="plus" />Tambah tujuan</Button>
          </section>
          {!hasActive && <p className="m-0 text-sm leading-relaxed text-warning">Belum ada tujuan yang aktif. Tambahkan satu tujuan untuk melanjutkan.</p>}
          <StepActions pending={pending} error={error} onBack={onBack}>
            {later}
            {hasActive && <Button size="lg" disabled={pending} onClick={onContinue}>{pending ? "Menyimpan…" : "Lanjutkan"}</Button>}
          </StepActions>
        </>
      )}
    </div>
  );
}

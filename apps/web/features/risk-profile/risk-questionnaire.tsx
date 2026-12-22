"use client";

import type { RiskQuestionnaire } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { lossExampleAmount, splitLoss } from "@iuno/domain/profile";
import { useEffect, useId, useState } from "react";
import { Money } from "@/components/data/values";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { StepActions } from "@/components/ui/step-actions";
import { DIMENSIONS } from "./dimensions";

/** Chosen option ID per question ID. */
export type RiskAnswers = Record<string, string>;
type Question = RiskQuestionnaire["questions"][number];

/** One screen per dimension, in the order of the questionnaire. */
function toSections({ questions }: RiskQuestionnaire) {
  const dimensions = [...new Set(questions.map(({ dimension }) => dimension))];
  return dimensions.map((dimension) => ({ dimension, questions: questions.filter((question) => question.dimension === dimension) }));
}

/** Answers from before the questionnaire changed may refer to what is no longer in it. */
export const answersIn = ({ questions }: RiskQuestionnaire, answers: RiskAnswers): RiskAnswers =>
  Object.fromEntries(Object.entries(answers).filter(([id, option]) => questions.some((question) => question.id === id && question.options.some((candidate) => candidate.id === option))));

type RiskQuestionnaireFormProps = {
  questionnaire: RiskQuestionnaire;
  answers: RiskAnswers;
  onChange: (answers: RiskAnswers) => void;
  /** For losses in Rupiah; `null` when it is not known. */
  monthlyBudget: string | null;
  pending: boolean;
  error: string | null;
  /** Moves the focus to the title, for when this replaces what was on screen. */
  focusTitle: boolean;
  onBack?: (() => void) | undefined;
  /** Called with an answer to every question. */
  onComplete: (answers: RiskAnswers) => void;
  secondaryAction?: React.ReactNode;
};

export function RiskQuestionnaireForm({ questionnaire, answers: given, onChange, monthlyBudget, pending, error, focusTitle, onBack, onComplete, secondaryAction }: RiskQuestionnaireFormProps) {
  const id = useId();
  const sections = toSections(questionnaire);
  const answers = answersIn(questionnaire, given);
  const isMissing = (question: Question) => answers[question.id] === undefined;
  const sectionOf = (question: Question | undefined) => Math.max(0, sections.findIndex(({ questions }) => question !== undefined && questions.includes(question)));

  const titleId = `${id}-title`;
  const optionId = (question: Question, option: string) => `${id}-${question.id}-${option}`;
  // A new object for every move, so pressing the same button again moves the focus again.
  const [view, setView] = useState(() => {
    const firstMissing = questionnaire.questions.find(isMissing);
    return { section: sectionOf(firstMissing), showMissing: false, focus: focusTitle ? titleId : null };
  });
  useEffect(() => { if (view.focus !== null) document.getElementById(view.focus)?.focus(); }, [view]);

  const index = Math.min(view.section, sections.length - 1);
  const section = sections[index];
  if (section === undefined) return null;
  const isLast = index === sections.length - 1;
  const open = (target: number) => setView({ section: target, showMissing: false, focus: titleId });

  function next() {
    // The last screen checks everything: the questionnaire may have changed in the meantime.
    const missing = (isLast ? questionnaire : section)?.questions.find(isMissing);
    if (missing) setView({ section: sectionOf(missing), showMissing: true, focus: optionId(missing, missing.options[0]?.id ?? "") });
    else if (isLast) onComplete(answers);
    else open(index + 1);
  }

  const { label, meaning, intro } = DIMENSIONS[section.dimension];
  return (
    <div className="grid gap-6">
      <section aria-labelledby={titleId} className="grid gap-7 rounded-xl border border-border bg-panel p-5 sm:p-6">
        <div className="grid gap-2">
          <p role="status" className="m-0 text-xs text-muted-foreground">Bagian {index + 1} dari {sections.length}</p>
          <h2 id={titleId} tabIndex={-1} className="m-0 scroll-mt-32 font-display text-2xl font-normal tracking-title outline-none">{label}</h2>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">{meaning} {intro}</p>
        </div>
        {section.questions.map((question) => (
          <QuestionField
            key={question.id}
            question={question}
            value={answers[question.id] ?? null}
            onChange={(option) => onChange({ ...answers, [question.id]: option })}
            optionId={(option) => optionId(question, option)}
            monthlyBudget={monthlyBudget}
            error={view.showMissing && isMissing(question)}
            disabled={pending}
          />
        ))}
      </section>
      <StepActions pending={pending} error={error} onBack={index === 0 ? onBack : () => open(index - 1)}>
        {secondaryAction}
        <Button size="lg" disabled={pending} onClick={next}>{pending ? "Menyimpan…" : isLast ? "Lihat hasil" : "Berikutnya"}</Button>
      </StepActions>
    </div>
  );
}

type QuestionFieldProps = {
  question: Question;
  value: string | null;
  onChange: (option: string) => void;
  optionId: (option: string) => string;
  monthlyBudget: string | null;
  error: boolean;
  disabled: boolean;
};

const toMoney = (value: bigint) => formatDecimal(value, MONEY_FRACTION_DIGITS);

function QuestionField({ question, value, onChange, optionId, monthlyBudget, error, disabled }: QuestionFieldProps) {
  const id = useId();
  const hasLosses = question.options.some(({ lossPercent }) => lossPercent !== null);
  const example = lossExampleAmount(monthlyBudget === null ? null : parseDecimal(monthlyBudget, MONEY_FRACTION_DIGITS));
  const describedBy = [error && `${id}-error`, hasLosses && `${id}-example`].filter(Boolean).join(" ");
  return (
    <div data-slot="question" className="grid gap-3">
      <p id={id} className="m-0 text-base leading-snug font-strong">{question.prompt}</p>
      {hasLosses && (
        <p id={`${id}-example`} className="m-0 text-sm leading-relaxed text-muted-foreground">
          Contohnya memakai <Money value={toMoney(example.investedMinor)} />, {example.isOwnBudget ? "yaitu budget investasimu selama setahun." : "karena budget investasimu belum ada."}
        </p>
      )}
      {error && <p id={`${id}-error`} className="m-0 text-sm text-negative">Pilih satu jawaban.</p>}
      <RadioGroup aria-labelledby={id} aria-describedby={describedBy || undefined} aria-invalid={error} required value={value} onValueChange={onChange} disabled={disabled} className="gap-2">
        {question.options.map(({ id: option, label, lossPercent }) => (
          <label
            key={option}
            htmlFor={optionId(option)}
            className="flex min-h-touch cursor-pointer items-center gap-3 rounded-md border border-border px-4 py-2.5 text-sm leading-snug transition-colors duration-(--duration-base) hover:border-iuno-blue/35 has-disabled:cursor-not-allowed has-data-[state=checked]:border-iuno-blue-soft has-data-[state=checked]:bg-iuno-blue/8"
          >
            <RadioGroupItem id={optionId(option)} value={option} />
            <span className="grid gap-0.5">
              {label}
              {lossPercent !== null && <LossExample investedMinor={example.investedMinor} lossPercent={lossPercent} />}
            </span>
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

function LossExample({ investedMinor, lossPercent }: { investedMinor: bigint; lossPercent: number }) {
  const { lostMinor, leftMinor } = splitLoss(investedMinor, lossPercent);
  return <span className="text-xs text-muted-foreground">Turun <Money value={toMoney(lostMinor)} />, tersisa <Money value={toMoney(leftMinor)} /></span>;
}

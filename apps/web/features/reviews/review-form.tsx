import { zodResolver } from "@hookform/resolvers/zod";
import { ThesisStatusSchema, type CompleteOutcomeReview, type OutcomeReview } from "@iuno/contracts";
import { useId } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, fieldErrorsOf, isOutdated } from "@/lib/api/errors";
import { todayInJakarta } from "@/lib/format";
import { useCompleteReview } from "@/lib/queries/reviews";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { THESES } from "./review-texts";

const API_FIELDS = ["lesson", "nextReviewOn"] as const;
/** From top to bottom. */
const VISUAL_ORDER = ["thesisStatus", "triggersChecked", "lesson", "nextReviewOn"] as const;

const ValuesSchema = z.object({
  thesisStatus: ThesisStatusSchema.nullable().refine((value) => value !== null, "Pilih salah satu dulu."),
  triggersChecked: z.enum(["yes", "no"]).nullable().refine((value) => value !== null, "Pilih salah satu dulu."),
  lesson: z.string().trim().max(2_000, "Paling panjang 2.000 karakter.").refine((lesson) => lesson === "" || lesson.length >= 3, "Tulis pelajarannya, minimal 3 huruf."),
  nextReviewOn: z.string().refine((date) => date === "" || date > todayInJakarta(), "Pilih tanggal setelah hari ini."),
});
type Values = z.input<typeof ValuesSchema>;
type Answered = z.output<typeof ValuesSchema>;

const valuesOf = (answers: OutcomeReview["answers"]): Values => answers === null
  ? { thesisStatus: null, triggersChecked: null, lesson: "", nextReviewOn: "" }
  : { thesisStatus: answers.thesisStatus, triggersChecked: answers.triggersChecked ? "yes" : "no", lesson: answers.lesson ?? "", nextReviewOn: "" };

type ReviewFormProps = {
  review: OutcomeReview;
  onSaved: () => void;
  /** Absent for the first answer: there is nothing to go back to. */
  onCancel?: (() => void) | undefined;
};

export const FIRST_ANSWER = "thesis-holds";

export function ReviewForm({ review, onSaved, onCancel }: ReviewFormProps) {
  const save = useCompleteReview();
  const keyFor = useIdempotencyKey();
  const [thesisId, triggersId] = [useId(), useId()];
  const { control, register, handleSubmit, setError, setFocus, formState: { errors } } = useForm<Values, unknown, Answered>({ defaultValues: valuesOf(review.answers), resolver: zodResolver(ValuesSchema), shouldFocusError: false });
  const busy = save.isPending;
  // The next one can only be planned together with the first answer.
  const canPlan = review.status === "open";

  function submit({ thesisStatus, triggersChecked, lesson, nextReviewOn }: Answered) {
    const input: CompleteOutcomeReview = { thesisStatus, triggersChecked: triggersChecked === "yes", lesson: lesson || null, nextReviewOn: canPlan && nextReviewOn !== "" ? nextReviewOn : null };
    void save.mutateAsync({ review, input, idempotencyKey: keyFor([review.id, review.version, input]) }).then(onSaved, (reason: unknown) => {
      const rejected = fieldErrorsOf(reason, API_FIELDS);
      for (const { name, message } of rejected) setError(name, { message });
      if (rejected[0]) setFocus(rejected[0].name);
    });
  }

  const describeFailure = (error: unknown) => isOutdated(error) ? "Tinjauan ini baru saja diubah dari tempat lain. Isianmu masih ada; simpan lagi untuk menggantinya." : describeApiError(error);
  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit, (invalid) => {
      const first = VISUAL_ORDER.find((name) => invalid[name] !== undefined);
      if (first) setFocus(first);
    })(event)}>
      <Controller control={control} name="thesisStatus" render={({ field: { value, onChange, onBlur, ref } }) => (
        <Question id={thesisId} text="Apakah alasanmu waktu itu masih berlaku?" error={errors.thesisStatus?.message}>
          {(group) => (
            <RadioGroup {...group} value={value} onValueChange={onChange} onBlur={onBlur} disabled={busy} className="gap-2 md:grid-cols-3">
              {ThesisStatusSchema.options.map((status, index) => (
                <RadioCard key={status} id={`thesis-${status}`} value={status} {...(index === 0 ? { ref } : {})}>
                  <strong className="font-strong">{THESES[status].label}</strong>
                  <span className="text-xs leading-relaxed text-muted-foreground">{THESES[status].about}</span>
                </RadioCard>
              ))}
            </RadioGroup>
          )}
        </Question>
      )} />
      <Controller control={control} name="triggersChecked" render={({ field: { value, onChange, onBlur, ref } }) => (
        <Question id={triggersId} text="Sudahkah kamu memeriksa hal yang bisa membatalkan alasanmu?" hint="Misalnya kabar terbaru tentang instrumennya, biayanya, atau tujuanmu yang berubah." error={errors.triggersChecked?.message}>
          {(group) => (
            <RadioGroup {...group} value={value} onValueChange={onChange} onBlur={onBlur} disabled={busy} className="gap-2 xs:grid-cols-2">
              <RadioCard id="triggers-yes" value="yes" ref={ref}>Sudah</RadioCard>
              <RadioCard id="triggers-no" value="no">Belum</RadioCard>
            </RadioGroup>
          )}
        </Question>
      )} />
      <Field optional label="Pelajaran" hint="Apa yang ingin kamu lakukan sama atau berbeda lain kali? Dienkripsi seperti jurnalmu." error={errors.lesson?.message}>
        {(props) => <Textarea {...props} rows={3} maxLength={2_000} readOnly={busy} {...register("lesson")} />}
      </Field>
      {canPlan && (
        <Field optional label="Tinjau lagi pada" hint="Kosongkan kalau tidak perlu ditinjau lagi." error={errors.nextReviewOn?.message} className="sm:max-w-[260px]">
          {(props) => <Input {...props} type="date" readOnly={busy} {...register("nextReviewOn")} />}
        </Field>
      )}
      <StepActions pending={busy} error={save.error !== null && fieldErrorsOf(save.error, API_FIELDS).length === 0 ? describeFailure(save.error) : null}>
        {onCancel && <Button variant="ghost" disabled={busy} onClick={onCancel}>Batal</Button>}
        <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : "Simpan tinjauan"}</OnlineButton>
      </StepActions>
    </form>
  );
}

type QuestionProps = {
  id: string;
  text: string;
  hint?: string;
  error: string | undefined;
  /** Spread these on the group. */
  children: (group: { "aria-labelledby": string; "aria-describedby": string | undefined; "aria-invalid": boolean; required: true }) => React.ReactNode;
};

function Question({ id, text, hint, error, children }: QuestionProps) {
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <p id={id} className="m-0 text-sm font-strong">{text}</p>
        {hint && <p id={`${id}-hint`} className="m-0 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
        {error && <p id={`${id}-error`} className="m-0 text-sm text-negative">{error}</p>}
      </div>
      {children({ "aria-labelledby": id, "aria-describedby": describedBy || undefined, "aria-invalid": error !== undefined, required: true })}
    </div>
  );
}

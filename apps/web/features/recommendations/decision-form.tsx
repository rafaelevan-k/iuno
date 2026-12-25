import { zodResolver } from "@hookform/resolvers/zod";
import { DecisionKindSchema, EmotionSchema, type Recommendation, type RecordDecision } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmotionSelect } from "@/components/ui/emotion-select";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { behaviorTab } from "@/lib/behavior-address";
import { formatDateTime, formatMoney, signOf, todayInJakarta } from "@/lib/format";
import { useRecordDecision } from "@/lib/queries/recommendations";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { useNow } from "@/lib/use-now";
import { DECISIONS, explainChoice } from "./decision-texts";
import { proposedAmount, subtract } from "./purchase-amounts";

const API_FIELDS = ["actualAmount", "reason", "reviewOn"] as const;
/** From top to bottom. */
const VISUAL_ORDER = ["decision", "actualAmount", "outside", "reason", "reviewOn"] as const;

const isPaused = (until: string | null, now: number) => until !== null && now < Date.parse(until);

/** Only what the choice uses is checked. `buys`: accepting means spending money. Before `pausedUntil`, that takes a reason. */
const createSchema = (buys: boolean, pausedUntil: string | null) => z.object({
  decision: DecisionKindSchema.nullable(),
  actualAmount: z.string(),
  /** That Iuno buys nothing. */
  outside: z.boolean(),
  reason: z.string().trim().max(1_000, "Paling panjang 1.000 karakter."),
  emotion: EmotionSchema.nullable(),
  reviewOn: z.string(),
}).superRefine(({ decision, actualAmount, outside, reason, reviewOn }, context) => {
  const reject = (path: (typeof VISUAL_ORDER)[number], message: string) => context.addIssue({ code: "custom", path: [path], message });
  if (decision === null) return reject("decision", "Pilih salah satu dulu.");
  if (decision === "accept" && buys) {
    if (signOf(actualAmount) !== 1) reject("actualAmount", "Isi nominal yang benar-benar kamu beli.");
    if (!outside) reject("outside", "Centang ini dulu supaya jelas siapa yang membeli.");
  }
  const mayBeEmpty = decision === "accept" && !isPaused(pausedUntil, Date.now());
  if (reason.length < 3 && !(mayBeEmpty && reason === "")) reject("reason", "Tulis alasanmu, minimal 3 huruf.");
  if (decision === "defer" && reviewOn <= todayInJakarta()) reject("reviewOn", "Pilih tanggal setelah hari ini.");
});
type Values = z.infer<ReturnType<typeof createSchema>>;

function toRequest({ decision, actualAmount, reason, emotion, reviewOn }: Values, buys: boolean): RecordDecision {
  switch (decision) {
    case "accept": return { decision, actualAmount: buys ? actualAmount : null, reason: reason || null, emotion };
    case "defer": return { decision, reason, reviewOn, emotion };
    default: return { decision: "reject", reason, emotion };
  }
}

type DecisionFormProps = {
  recommendation: Recommendation;
  /** Why the result may no longer hold. */
  stale: string | null;
  onSaved: () => void;
  /** Absent for the first decision: there is nothing to go back to. */
  onCancel?: (() => void) | undefined;
};

export const FIRST_CHOICE = "decision-accept";

export function DecisionForm({ recommendation: { id, action, purchases, investableCash, disclaimer, pausedUntil }, stale, onSaved, onCancel }: DecisionFormProps) {
  const buys = action === "CONSIDER_BUY";
  const save = useRecordDecision(id);
  const keyFor = useIdempotencyKey();
  const titleId = useId();
  const confirmId = useId();
  const { control, register, handleSubmit, setError, setFocus, clearErrors, formState: { errors } } = useForm<Values>({
    defaultValues: { decision: null, actualAmount: "", outside: false, reason: "", emotion: null, reviewOn: "" },
    resolver: zodResolver(createSchema(buys, pausedUntil)),
    shouldFocusError: false,
  });
  const [decision, actualAmount] = useWatch({ control, name: ["decision", "actualAmount"] });
  const busy = save.isPending;
  const proposed = proposedAmount(purchases);
  const above = subtract(actualAmount, proposed);
  const now = useNow();
  const paused = now !== null && isPaused(pausedUntil, now);
  const needsReason = decision !== "accept" || paused;

  function submit(values: Values) {
    const input = toRequest(values, buys);
    save.mutate({ input, idempotencyKey: keyFor(input) }, {
      onSuccess: onSaved,
      onError: (reason) => {
        const rejected = fieldErrorsOf(reason, API_FIELDS);
        for (const { name, message } of rejected) setError(name, { message });
        if (rejected[0]) setFocus(rejected[0].name);
      },
    });
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit, (invalid) => {
      const first = VISUAL_ORDER.find((name) => invalid[name] !== undefined);
      if (first) setFocus(first);
    })(event)}>
      {paused && (
        <section aria-label="Jeda pertimbangan" className="grid gap-2 rounded-md bg-iuno-blue/16 p-4 text-sm leading-relaxed">
          <p className="m-0 flex items-start gap-3"><Icon name="clock" className="mt-0.5 size-4 shrink-0 text-iuno-blue-soft" /><span><strong className="block font-strong">Jeda pertimbangan sampai {formatDateTime(pausedUntil)}</strong>Beberapa pembelianmu terjadi tak lama setelah harganya naik tajam. Kamu bisa menunggu, menundanya, atau tetap melanjutkan sekarang dengan menulis alasan.</span></p>
          <Link href={behaviorTab("patterns")} className="inline-flex min-h-touch items-center justify-self-start pl-7 text-iuno-blue-soft underline-offset-4 hover:underline">Lihat atau koreksi polanya</Link>
        </section>
      )}
      <div className="grid gap-3">
        <p id={titleId} className="m-0 text-sm font-strong">Apa keputusanmu?</p>
        {errors.decision && <p id={`${titleId}-error`} className="m-0 text-sm text-negative">{errors.decision.message}</p>}
        <Controller control={control} name="decision" render={({ field: { value, onChange, onBlur, ref } }) => (
          <RadioGroup aria-labelledby={titleId} aria-describedby={errors.decision && `${titleId}-error`} aria-invalid={errors.decision !== undefined} required value={value} onValueChange={(next) => { onChange(next); clearErrors(); }} onBlur={onBlur} disabled={busy} className="gap-2 md:grid-cols-3">
            {DecisionKindSchema.options.map((kind, index) => (
              <RadioCard key={kind} id={`decision-${kind}`} value={kind} {...(index === 0 ? { ref } : {})}>
                <strong className="font-strong">{DECISIONS[kind].choice}</strong>
                <span className="text-xs leading-relaxed text-muted-foreground">{explainChoice(kind, action)}</span>
              </RadioCard>
            ))}
          </RadioGroup>
        )} />
      </div>

      {decision !== null && (
        <div className="grid items-start gap-5 sm:grid-cols-2">
          {decision === "accept" && stale !== null && <p role="status" className="m-0 rounded-md bg-warning/10 p-4 text-sm leading-relaxed sm:col-span-2">{stale}</p>}
          {decision === "accept" && buys && <>
            <Controller control={control} name="actualAmount" render={({ field }) => (
              <Field label="Nominal yang kamu beli" hint={`Boleh berbeda dari usulan Iuno, ${formatMoney(proposed)}. Belum termasuk biaya.`} error={errors.actualAmount?.message} className="sm:col-span-2">
                {(props) => <>
                  <MoneyInput {...props} {...field} readOnly={busy} />
                  {signOf(above) > 0 && <p role="status" className="m-0 text-sm leading-relaxed text-warning">{formatMoney(above)} di atas usulan. Iuno belum memeriksa nominal ini terhadap batas porsi dan kas yang bisa kamu investasikan, yaitu {formatMoney(investableCash)}.</p>}
                </>}
              </Field>
            )} />
            <div className="grid gap-2 sm:col-span-2">
              <div className="flex items-start gap-3">
                <Controller control={control} name="outside" render={({ field: { value, onChange, onBlur, ref } }) => (
                  <Checkbox ref={ref} id={confirmId} required checked={value} onCheckedChange={(checked) => onChange(checked === true)} onBlur={onBlur} disabled={busy} aria-invalid={errors.outside !== undefined} aria-describedby={errors.outside && `${confirmId}-error`} className="mt-0.5" />
                )} />
                <label htmlFor={confirmId} className="cursor-pointer text-sm leading-relaxed">Saya membeli sendiri lewat bank, broker, atau agen reksa dana saya. Iuno tidak membeli apa pun.</label>
              </div>
              {errors.outside && <p id={`${confirmId}-error`} className="m-0 text-sm text-negative">{errors.outside.message}</p>}
            </div>
          </>}

          <Field optional={!needsReason} label="Alasan" hint={paused && decision === "accept" ? "Kenapa tidak menunggu sampai jedanya selesai?" : "Supaya nanti kamu ingat kenapa memutuskan ini."} error={errors.reason?.message} className="sm:col-span-2">
            {(props) => <Textarea {...props} rows={3} maxLength={1_000} readOnly={busy} {...register("reason")} />}
          </Field>
          {decision === "defer" && (
            <Field label="Lihat lagi pada" error={errors.reviewOn?.message}>
              {(props) => <Input {...props} type="date" readOnly={busy} {...register("reviewOn")} />}
            </Field>
          )}
          <Controller control={control} name="emotion" render={({ field: { value, onChange } }) => <EmotionSelect label="Perasaanmu sekarang" value={value} onChange={onChange} disabled={busy} />} />
        </div>
      )}

      <p className="m-0 text-xs leading-relaxed text-muted-foreground">{disclaimer.text}</p>
      <StepActions pending={busy} error={save.error !== null && fieldErrorsOf(save.error, API_FIELDS).length === 0 ? describeApiError(save.error) : null}>
        {onCancel && <Button variant="ghost" disabled={busy} onClick={onCancel}>Batal</Button>}
        <OnlineButton type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : "Simpan keputusan"}</OnlineButton>
      </StepActions>
    </form>
  );
}

import { AskAssistantSchema, MAX_QUESTION_LENGTH, type AssistantDataKind, type AssistantOptions } from "@iuno/contracts";
import { useState } from "react";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ALL_KINDS, DATA_KINDS } from "./data-kinds";

export const QUESTION = "assistant-question";
export const SCOPE = "assistant-scope";

type ComposerProps = {
  text: string;
  onChange: (text: string) => void;
  onAsk: () => void;
  /** What the question is about, if it was asked where an instrument is shown. */
  about: { name: string } | null;
  onForgetAbout: () => void;
  kinds: readonly AssistantDataKind[];
  estimate: AssistantOptions["estimate"] | undefined;
  /** What is left of the budget. */
  remaining: string | undefined;
  isSending: boolean;
  /** Why nothing can be asked now; null when it can. */
  blocked: string | null;
  error: string | null;
};

export function Composer({ text, onChange, onAsk, about, onForgetAbout, kinds, estimate, remaining, isSending, blocked, error }: ComposerProps) {
  const [isChecked, setIsChecked] = useState(false);
  const isLongEnough = AskAssistantSchema.shape.question.safeParse(text).success;
  const labels = ALL_KINDS.filter((kind) => kinds.includes(kind)).map((kind) => DATA_KINDS[kind].label);
  const submit = () => {
    if (isSending || blocked !== null) return;
    setIsChecked(true);
    if (!isLongEnough) return document.getElementById(QUESTION)?.focus();
    setIsChecked(false);
    onAsk();
  };
  return (
    <form noValidate aria-label="Tanya Assistant" className="grid min-w-0 gap-3 rounded-2xl bg-card p-4 shadow-lit ring-1 ring-iuno-blue-soft/25 transition-shadow duration-(--duration-slow) has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-ring/60 xs:p-5 sm:p-6" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <Field
        id={QUESTION}
        label="Pertanyaanmu"
        hint="Dikirim ke AI persis seperti yang kamu tulis, jadi jangan sertakan nomor rekening atau data pribadi lain."
        error={isChecked && !isLongEnough ? "Tulis pertanyaannya dulu, paling sedikit 3 huruf." : undefined}
      >
        {(control) => (
          <Textarea
            {...control} className="scroll-my-40 border-transparent bg-transparent px-0 text-lg focus-visible:border-transparent focus-visible:ring-0 md:text-lg" rows={3} maxLength={MAX_QUESTION_LENGTH} value={text}
            placeholder="Misalnya: Apakah dana daruratku sudah cukup?"
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); } }}
          />
        )}
      </Field>
      {about !== null && (
        <p className="m-0 flex flex-wrap items-center gap-x-3 text-sm">
          <span className="min-w-0 wrap-anywhere">Tentang <strong className="font-strong">{about.name}</strong></span>
          <button type="button" className="inline-flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline underline-offset-4" onClick={() => { onForgetAbout(); document.getElementById(QUESTION)?.focus(); }}>Tanya hal lain</button>
        </p>
      )}
      <p className="m-0 flex flex-wrap items-center gap-x-3 text-sm leading-relaxed text-muted-foreground">
        <span>{labels.length === 0 ? "Tidak ada datamu yang ikut dikirim." : `Boleh ikut dikirim: ${labels.join(", ")}.`}</span>
        <button type="button" className="inline-flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline underline-offset-4" onClick={() => document.getElementById(SCOPE)?.focus()}>Ubah data</button>
      </p>
      {error !== null && <p role="alert" className="m-0 flex items-start gap-3 text-sm leading-relaxed text-negative"><Icon name="alert" className="mt-0.5 size-4 shrink-0" />{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <p id="assistant-cost" className="m-0 text-sm leading-relaxed text-muted-foreground">
          {blocked ?? <>
            {estimate == null ? "Biayanya belum bisa diperkirakan." : <>Sekitar <Money value={estimate.typical} fractionDigits={0} /> per pertanyaan.</>}
            {remaining !== undefined && <> Sisa budget <Money value={remaining} fractionDigits={0} />.</>}
          </>}
        </p>
        <OnlineButton type="submit" aria-describedby="assistant-cost" disabled={isSending || blocked !== null}>{isSending ? "Mengirim…" : "Tanyakan"}</OnlineButton>
      </div>
    </form>
  );
}

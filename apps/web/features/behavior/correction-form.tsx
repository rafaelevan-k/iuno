import type { BehaviorSignal } from "@iuno/contracts";
import Link from "next/link";
import { useId, useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogClose, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, isOutdated } from "@/lib/api/errors";
import { behaviorTab } from "@/lib/behavior-address";
import { useCorrectSignal } from "@/lib/queries/behavior";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { describeEvidence } from "./evidence-line";
import { SIGNALS } from "./signal-texts";

type CorrectionFormProps = {
  signal: BehaviorSignal;
  /** Whether enough evidence was left for the pattern to stay. */
  onSaved: (staysInForce: boolean) => void;
};

/** Leaves evidence out. Belongs in a dialog. */
export function CorrectionForm({ signal, onSaved }: CorrectionFormProps) {
  const save = useCorrectSignal();
  const keyFor = useIdempotencyKey();
  const groupId = useId();
  const [excluded, setExcluded] = useState(() => new Set(signal.evidence.filter(({ counts }) => !counts).map(({ key }) => key)));
  const [note, setNote] = useState(signal.note ?? "");
  const busy = save.isPending;

  function toggle(key: string, counts: boolean) {
    const next = new Set(excluded);
    if (counts) next.delete(key);
    else next.add(key);
    setExcluded(next);
  }

  function submit() {
    // The evidence may have changed since the form was opened.
    const input = { excludedEvidence: signal.evidence.map(({ key }) => key).filter((key) => excluded.has(key)), note: note.trim() || null };
    void save.mutateAsync({ signal, input, idempotencyKey: keyFor([signal.id, signal.version, input]) }).then(({ isInForce }) => onSaved(isInForce), () => undefined);
  }

  return (
    <form className="grid gap-6" onSubmit={(event) => { event.preventDefault(); if (!busy) submit(); }}>
      <DialogHeader>
        <DialogTitle>Ubah bukti</DialogTitle>
        <DialogDescription>{SIGNALS[signal.type].name}. Hilangkan centang dari yang tidak menggambarkan keputusanmu. Iuno juga tidak memakainya lagi untuk pola berikutnya.</DialogDescription>
      </DialogHeader>
      <div role="group" aria-label="Bukti yang dihitung" className="grid gap-4">
        {signal.evidence.map((evidence, index) => (
          <div key={evidence.key} className="flex items-start gap-3">
            <Checkbox id={`${groupId}-${index}`} checked={!excluded.has(evidence.key)} onCheckedChange={(checked) => toggle(evidence.key, checked === true)} disabled={busy} className="mt-0.5" />
            <label htmlFor={`${groupId}-${index}`} className="cursor-pointer text-sm leading-relaxed wrap-anywhere">{describeEvidence(evidence).text}</label>
          </div>
        ))}
      </div>
      <Field optional label="Catatan" hint={<>Disimpan tanpa enkripsi. Tulis hal yang pribadi di <Link href={behaviorTab("journal")} className="text-iuno-blue-soft underline underline-offset-4">jurnal</Link>.</>}>
        {(props) => <Textarea {...props} rows={2} maxLength={500} readOnly={busy} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
      <StepActions pending={busy} error={save.error === null ? null : isOutdated(save.error) ? "Pola ini baru saja berubah. Periksa lagi buktinya, lalu simpan." : describeApiError(save.error)}>
        <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
        <OnlineButton type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan koreksi"}</OnlineButton>
      </StepActions>
    </form>
  );
}

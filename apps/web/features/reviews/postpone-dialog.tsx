import type { OutcomeReview } from "@iuno/contracts";
import { useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StepActions } from "@/components/ui/step-actions";
import { describeApiError, fieldErrorsOf, isOutdated } from "@/lib/api/errors";
import { todayInJakarta } from "@/lib/format";
import { usePostponeReview } from "@/lib/queries/reviews";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

const FIELD = "postpone-date";
const LATER = "Pilih tanggal setelah hari ini.";

/** Moves a review to another day. Belongs in a dialog. */
export function PostponeForm({ review, onSaved }: { review: OutcomeReview; onSaved: (dueOn: string) => void }) {
  const save = usePostponeReview();
  const keyFor = useIdempotencyKey();
  const [dueOn, setDueOn] = useState("");
  const [tooEarly, setTooEarly] = useState(false);
  const rejected = fieldErrorsOf(save.error, ["dueOn"])[0]?.message;
  const busy = save.isPending;

  function submit() {
    if (dueOn <= todayInJakarta()) {
      setTooEarly(true);
      document.getElementById(FIELD)?.focus();
      return;
    }
    const input = { dueOn };
    void save.mutateAsync({ review, input, idempotencyKey: keyFor([review.id, review.version, input]) }).then((saved) => onSaved(saved.dueOn), () => undefined);
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => { event.preventDefault(); if (!busy) submit(); }}>
      <DialogHeader>
        <DialogTitle>Tunda tinjauan</DialogTitle>
        <DialogDescription>Pilih kapan kamu ingin menengoknya lagi.{review.source.type === "journal_entry" && " Tanggal tinjau di jurnalnya ikut pindah."}</DialogDescription>
      </DialogHeader>
      <Field id={FIELD} label="Tinjau pada" error={tooEarly ? LATER : rejected}>
        {(props) => <Input {...props} type="date" readOnly={busy} value={dueOn} onChange={(event) => { setDueOn(event.target.value); setTooEarly(false); }} />}
      </Field>
      <StepActions pending={busy} error={save.error === null || rejected !== undefined ? null : isOutdated(save.error) ? "Tinjauan ini baru saja diubah dari tempat lain. Simpan lagi untuk tetap menundanya." : describeApiError(save.error)}>
        <DialogClose asChild><Button variant="ghost" disabled={busy}>Batal</Button></DialogClose>
        <OnlineButton type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Tunda"}</OnlineButton>
      </StepActions>
    </form>
  );
}

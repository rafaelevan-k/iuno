import { zodResolver } from "@hookform/resolvers/zod";
import type { JournalEntry } from "@iuno/contracts";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Controller, useForm } from "react-hook-form";
import { DateTime } from "@/components/data/values";
import { describeSaved, type SavedOutcome } from "@/components/saved-outcome";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogClose, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmotionSelect } from "@/components/ui/emotion-select";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { removeDraft, writeDraft, type DraftPlace, type JournalDraft, type JournalValues } from "@/lib/journal-drafts";
import type { PendingEntry } from "@/lib/offline/pending";
import { errorOf, useSaveChange, type Saved } from "@/lib/queries/changes";
import { useConsents } from "@/lib/queries/onboarding";
import { EntryLinks } from "./entry-links";
import { createSchema, EMPTY, fromDraft, isSame, toRequest, valuesOf, valuesOfRequest } from "./journal-form-values";

const API_FIELDS = ["thesis", "expectation", "reviewOn", "instrumentId", "transactionId", "recommendationId"] as const;

export type EntryFormProps = {
  accountId: string;
  /** The entry to change, or `null` for a new one. */
  entry: JournalEntry | null;
  /** What was changed about it and is not on the server yet: the form goes on from there. */
  pending?: PendingEntry | undefined;
  /** What was written before and not saved. */
  draft: JournalDraft | null;
  onSaved: (outcome: SavedOutcome) => void;
  onSavingChange: (saving: boolean) => void;
};

export const draftPlaceOf = ({ accountId, entry, pending }: Pick<EntryFormProps, "accountId" | "entry" | "pending">): DraftPlace => ({ accountId, entryId: entry?.id ?? pending?.entityId ?? null });

/** Writes an entry, and keeps a draft of it on this device until it is saved. Belongs in a dialog. */
export function EntryForm({ accountId, entry, pending, draft: restored, onSaved, onSavingChange }: EntryFormProps) {
  const save = useSaveChange();
  // It can be sent while the form is open, and then the form still changes the same thing.
  const [earlier] = useState(pending);
  const start = earlier?.kind === "delete" ? null : earlier?.data ?? null;
  const [original] = useState(() => start !== null ? valuesOfRequest(start) : entry === null ? EMPTY : valuesOf(entry));
  const [place] = useState(() => draftPlaceOf({ accountId, entry, pending }));
  const [draft, setDraft] = useState(restored);
  const [keepsDraft, setKeepsDraft] = useState(true);
  const [refusal] = useState(() => earlier?.problem ? errorOf(earlier.problem) : null);
  const [refused] = useState(() => Object.fromEntries(fieldErrorsOf(refusal, API_FIELDS).map(({ name, message }) => [name, { type: "server", message }])));
  const { control, register, handleSubmit, setValue, setError, setFocus, reset, subscribe, formState: { errors } } = useForm<JournalValues>({
    defaultValues: draft === null ? original : fromDraft(draft, original),
    errors: refused,
    resolver: zodResolver(createSchema(original.reviewOn)),
  });

  // On every change, and only then: a draft that is only looked at keeps its time and version.
  const version = entry?.version ?? null;
  useEffect(() => subscribe({
    formState: { values: true },
    callback: ({ values }) => {
      // False when this device does not keep it.
      const kept = isSame(values, original) ? removeDraft(place).then(() => true) : writeDraft(place, { version, values });
      void kept.then(setKeepsDraft);
    },
  }), [subscribe, place, version, original]);

  const busy = save.isPending;
  useEffect(() => onSavingChange(busy), [busy, onSavingChange]);
  const outcome = useRef<HTMLDivElement>(null);
  const failure = save.error ?? (save.isIdle ? refusal : null);
  // Only now, because the fields cannot take the focus while it is being saved.
  useEffect(() => {
    const [rejected] = fieldErrorsOf(save.error, API_FIELDS);
    if (rejected) setFocus(rejected.name);
  }, [save.error, setFocus]);
  const generalFailure = failure !== null && fieldErrorsOf(failure, API_FIELDS).length === 0 ? describeApiError(failure) : null;
  useEffect(() => { if (generalFailure !== null) outcome.current?.scrollIntoView({ block: "nearest" }); }, [generalFailure]);

  const isNew = entry === null && (earlier?.seen ?? null) === null;
  function submit(form: JournalValues) {
    const done = (saved: Saved) => {
      void removeDraft(place);
      onSaved(describeSaved(saved, { title: isNew ? "Tersimpan di jurnal" : "Perubahan tersimpan" }));
    };
    if (entry !== null && !earlier && isSame(form, original)) return done({ at: "server", isMerged: false });
    save.mutate({ entity: "journal_entry", entityId: place.entryId, seen: entry ?? earlier?.seen ?? null, after: earlier && { id: earlier.id, data: start }, data: toRequest(form) }, {
      onSuccess: done,
      onError: (reason) => {
        for (const { name, message } of fieldErrorsOf(reason, API_FIELDS)) setError(name, { message });
      },
    });
  }

  function discardDraft() {
    // The fields are registered again when this is on screen, and only then can one be focused.
    flushSync(() => { reset(original); setDraft(null); save.reset(); });
    void removeDraft(place);
    setFocus("thesis");
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <DialogHeader>
        <DialogTitle>{isNew && !earlier ? "Tulis jurnal" : "Ubah jurnal"}</DialogTitle>
        <DialogDescription>Tulis alasannya sekarang, selagi hasilnya belum terlihat. {keepsDraft ? "Draf tersimpan terenkripsi di perangkat ini sampai kamu menyimpan, membuang, atau keluar dari akun." : "Perangkat ini tidak bisa menyimpan draf, jadi tulisanmu hilang kalau ditutup sebelum disimpan."}</DialogDescription>
      </DialogHeader>
      {draft !== null && <RestoredDraft savedAt={draft.savedAt} outdated={entry !== null && draft.version !== entry.version} onDiscard={discardDraft} disabled={busy} />}

      <Field label="Tesis" hint="Apa yang kamu lakukan atau tidak lakukan, dan kenapa." error={errors.thesis?.message}>
        {(props) => <Textarea {...props} rows={6} maxLength={5_000} readOnly={busy} {...register("thesis")} />}
      </Field>
      <Field optional label="Ekspektasi" hint="Yang menurutmu akan terjadi, dan yang akan membuktikan kamu keliru." error={errors.expectation?.message}>
        {(props) => <Textarea {...props} rows={3} maxLength={2_000} readOnly={busy} {...register("expectation")} />}
      </Field>
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <Controller control={control} name="emotion" render={({ field: { value, onChange } }) => <EmotionSelect label="Perasaanmu" value={value} onChange={onChange} disabled={busy} />} />
        <Field optional label="Tinjau lagi pada" error={errors.reviewOn?.message}>
          {(props) => <Input {...props} type="date" readOnly={busy} {...register("reviewOn")} />}
        </Field>
      </div>
      <EntryLinks control={control} errors={errors} setValue={setValue} entry={entry} disabled={busy} />
      <Controller control={control} name="aiAllowed" render={({ field: { value, onChange, onBlur, ref } }) => <AiPermission ref={ref} checked={value} onChange={onChange} onBlur={onBlur} disabled={busy} />} />

      <div ref={outcome}>
        <StepActions pending={busy} savesOffline error={generalFailure}>
          <DialogClose asChild><Button variant="ghost" disabled={busy}>Tutup</Button></DialogClose>
          <Button type="submit" size="lg" disabled={busy}>{busy ? "Menyimpan…" : isNew ? "Simpan ke jurnal" : "Simpan perubahan"}</Button>
        </StepActions>
      </div>
    </form>
  );
}

function RestoredDraft({ savedAt, outdated, disabled, onDiscard }: { savedAt: string; outdated: boolean; disabled: boolean; onDiscard: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <section aria-label="Draf" className="grid gap-3 rounded-md bg-iuno-blue/16 p-4 text-sm leading-relaxed">
      <p role="status" className="m-0">Draf dari <DateTime value={savedAt} /> dipulihkan.{outdated && " Entri ini sudah berubah sejak draf itu ditulis. Kalau disimpan, draf ini menggantikan isinya yang sekarang."}</p>
      {/* The same button asks and confirms, so the focus stays on it. */}
      <div className="flex flex-wrap gap-2">
        <Button variant={asking ? "destructive" : "secondary"} disabled={disabled} onClick={() => asking ? onDiscard() : setAsking(true)}>{asking ? "Ya, buang tulisan ini" : "Buang draf"}</Button>
        {asking && <Button variant="ghost" onClick={() => setAsking(false)}>Jangan dibuang</Button>}
      </div>
    </section>
  );
}

type AiPermissionProps = { checked: boolean; onChange: (allowed: boolean) => void; onBlur: () => void; disabled: boolean; ref: React.Ref<HTMLButtonElement> };

/** Off until the user turns it on, for every entry again. */
function AiPermission({ checked, onChange, onBlur, disabled, ref }: AiPermissionProps) {
  const id = useId();
  const consents = useConsents().data;
  const isAgreed = consents?.items.some(({ type, provider, status }) => type === "ai_journal_processing" && provider === consents.aiProvider.id && status === "granted");
  return (
    <div className="flex items-start gap-3 rounded-lg bg-iuno-blue/8 p-4">
      <Checkbox ref={ref} id={id} checked={checked} onCheckedChange={(next) => onChange(next === true)} onBlur={onBlur} disabled={disabled} aria-describedby={`${id}-hint`} className="mt-0.5" />
      <div className="grid gap-1.5">
        <label htmlFor={id} className="cursor-pointer text-sm font-strong">Izinkan AI membaca entri ini</label>
        <p id={`${id}-hint`} className="m-0 text-xs leading-relaxed text-muted-foreground">
          Mati kecuali kamu menyalakannya. Kalau dinyalakan, tulisan ini dikirim ke penyedia AI{consents && ` (${consents.aiProvider.name})`} saat kamu meminta analisis yang memakai jurnal. Tanpa izin ini, tulisanmu tidak dikirim.
          {isAgreed === false && " Kamu belum menyetujui pemrosesan jurnal oleh AI secara umum, jadi untuk sekarang izin ini belum berpengaruh."}
        </p>
      </div>
    </div>
  );
}

import { zodResolver } from "@hookform/resolvers/zod";
import type { JournalEntry } from "@iuno/contracts";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Controller, useForm } from "react-hook-form";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogClose, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmotionSelect } from "@/components/ui/emotion-select";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StepActions } from "@/components/ui/step-actions";
import { Textarea } from "@/components/ui/textarea";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError, fieldErrorsOf, isOutdated } from "@/lib/api/errors";
import { removeDraft, writeDraft, type DraftPlace, type JournalDraft, type JournalValues } from "@/lib/journal-drafts";
import { useLatestEntry, useSaveEntry } from "@/lib/queries/journal";
import { useConsents } from "@/lib/queries/onboarding";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { EntryLinks } from "./entry-links";
import { createSchema, EMPTY, fromDraft, isSame, onTopOf, toRequest, valuesOf } from "./journal-form-values";

const API_FIELDS = ["thesis", "expectation", "reviewOn", "instrumentId", "transactionId", "recommendationId"] as const;

/** Removed from somewhere else. */
const isGone = (error: unknown) => error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND";

function describeSaveError(error: unknown) {
  if (isOutdated(error)) return "Entri ini sudah diubah dari tempat lain, jadi tulisanmu belum disimpan. Coba simpan lagi untuk melihat isi terbarunya.";
  if (isGone(error)) return "Entri ini sudah dihapus dari tempat lain, jadi tulisanmu belum disimpan. Simpan lagi untuk membuatnya sebagai entri baru.";
  return describeApiError(error);
}

/** False when this device does not keep it. */
async function keepDraft(place: DraftPlace, basis: JournalEntry | null, values: JournalValues) {
  if (!isSame(values, basis === null ? EMPTY : valuesOf(basis))) return writeDraft(place, { version: basis?.version ?? null, values });
  await removeDraft(place);
  return true;
}

type EntryFormProps = {
  accountId: string;
  /** The entry to change, or `null` for a new one. */
  entry: JournalEntry | null;
  /** What was written before and not saved. */
  draft: JournalDraft | null;
  onSaved: () => void;
};

/** Writes an entry, and keeps a draft of it on this device until it is saved. Belongs in a dialog. */
export function EntryForm({ accountId, entry, draft: restored, onSaved }: EntryFormProps) {
  const save = useSaveEntry();
  const latestEntry = useLatestEntry();
  const keyFor = useIdempotencyKey();
  // The version that this form started from. A newer one from elsewhere must not be replaced unnoticed.
  const [basis, setBasis] = useState(entry);
  const [newer, setNewer] = useState<JournalEntry | null>(null);
  const place = { accountId, entryId: entry?.id ?? null };
  const [draft, setDraft] = useState(restored);
  const [keepsDraft, setKeepsDraft] = useState(true);
  const original = basis === null ? EMPTY : valuesOf(basis);
  const { control, register, handleSubmit, getValues, setValue, setError, setFocus, reset, subscribe, formState: { errors } } = useForm<JournalValues>({
    defaultValues: draft === null ? original : fromDraft(draft, entry),
    resolver: zodResolver(createSchema(original.reviewOn)),
  });

  // On every change, and only then: a draft that is only looked at keeps its time and version.
  useEffect(() => subscribe({
    formState: { values: true },
    callback: ({ values }) => void keepDraft({ accountId, entryId: entry?.id ?? null }, basis, values).then(setKeepsDraft),
  }), [subscribe, accountId, entry, basis]);

  const busy = save.isPending;
  const outcome = useRef<HTMLDivElement>(null);
  const failure = save.error;
  useEffect(() => {
    if (failure !== null && fieldErrorsOf(failure, API_FIELDS).length === 0) outcome.current?.scrollIntoView({ block: "nearest" });
  }, [failure, newer]);

  function submit(form: JournalValues) {
    const done = () => { void removeDraft(place); onSaved(); };
    if (basis !== null && isSame(form, original)) return done();
    const input = toRequest(form);
    save.mutate({ entry: basis, input, idempotencyKey: keyFor([basis?.id, basis?.version, input]) }, {
      onSuccess: done,
      onError: (reason) => {
        const rejected = fieldErrorsOf(reason, API_FIELDS);
        for (const { name, message } of rejected) setError(name, { message });
        if (rejected[0]) setFocus(rejected[0].name);
        if (basis !== null && isGone(reason)) setBasis(null);
        // When it cannot be loaded, the message of the failure stays and saving can be tried again.
        if (basis !== null && isOutdated(reason)) void latestEntry(basis.id).then(setNewer, () => undefined);
      },
    });
  }

  /** Starts again from what is saved. */
  function startFrom(latest: JournalEntry | null) {
    // The fields are registered again when this is on screen, and only then can one be focused.
    flushSync(() => {
      setBasis(latest);
      reset(latest === null ? EMPTY : valuesOf(latest));
      setDraft(null);
      setNewer(null);
      save.reset();
    });
    void removeDraft(place);
    setFocus("thesis");
  }

  function keepWriting(latest: JournalEntry, before: JournalEntry) {
    const kept = onTopOf(latest, getValues(), before);
    flushSync(() => {
      setValue("aiAllowed", kept.aiAllowed);
      setBasis(latest);
      setNewer(null);
      save.reset();
    });
    void keepDraft(place, latest, kept).then(setKeepsDraft);
    setFocus("thesis");
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <DialogHeader>
        <DialogTitle>{entry === null ? "Tulis jurnal" : "Ubah jurnal"}</DialogTitle>
        <DialogDescription>Tulis alasannya sekarang, selagi hasilnya belum terlihat. {keepsDraft ? "Draf tersimpan terenkripsi di perangkat ini sampai kamu menyimpan, membuang, atau keluar dari akun." : "Perangkat ini tidak bisa menyimpan draf, jadi tulisanmu hilang kalau ditutup sebelum disimpan."}</DialogDescription>
      </DialogHeader>
      {draft !== null && <RestoredDraft savedAt={draft.savedAt} outdated={entry !== null && draft.version !== entry.version} onDiscard={() => startFrom(basis)} disabled={busy} />}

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
      <EntryLinks control={control} errors={errors} setValue={setValue} entry={basis} disabled={busy} />
      <Controller control={control} name="aiAllowed" render={({ field: { value, onChange, onBlur, ref } }) => <AiPermission ref={ref} checked={value} onChange={onChange} onBlur={onBlur} disabled={busy} />} />

      <div ref={outcome} className="grid gap-4">
        {newer !== null && basis !== null && (
          <section aria-label="Versi terbaru" className="grid gap-3 rounded-md bg-warning/10 p-4 text-sm leading-relaxed">
            <p role="alert" className="m-0">Entri ini diubah dari tempat lain pada <DateTime value={newer.updatedAt} />. Isinya sekarang:</p>
            <blockquote className="m-0 max-h-40 overflow-y-auto border-l-2 border-border pl-4 whitespace-pre-line wrap-anywhere" tabIndex={0}>{[newer.thesis, newer.expectation].filter(Boolean).join("\n\n")}</blockquote>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => startFrom(newer)}>Pakai isi yang sekarang</Button>
              <Button variant="ghost" onClick={() => keepWriting(newer, basis)}>Lanjutkan tulisanku</Button>
            </div>
          </section>
        )}
        <StepActions pending={busy} error={failure !== null && newer === null && fieldErrorsOf(failure, API_FIELDS).length === 0 ? describeSaveError(failure) : null}>
          <DialogClose asChild><Button variant="ghost" disabled={busy}>Tutup</Button></DialogClose>
          <OnlineButton type="submit" size="lg" disabled={busy || newer !== null}>{busy ? "Menyimpan…" : entry === null ? "Simpan ke jurnal" : "Simpan perubahan"}</OnlineButton>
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

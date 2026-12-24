"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ConsentFormSchema, type Consent, type ConsentForm, type ConsentList, type Onboarding, type RecordConsent } from "@iuno/contracts";
import { useId } from "react";
import { Controller, useForm, type Control } from "react-hook-form";
import { Icon } from "@/components/icons";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { StepActions } from "@/components/ui/step-actions";
import { describeApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import type { LegalDocument, LegalDocuments, LegalDocumentType } from "@/lib/legal-documents";
import { useConsents, useSaveConsents } from "@/lib/queries/onboarding";

const REQUIRED: { type: LegalDocumentType; title: string; agreement: string }[] = [
  { type: "privacy_notice", title: "Pemberitahuan privasi", agreement: "Saya sudah membaca pemberitahuan privasi dan menyetujui pemrosesan data saya." },
  { type: "disclaimer", title: "Batasan Iuno", agreement: "Saya memahami batasan Iuno dan memutuskan setiap transaksi sendiri." },
];

const validate = zodResolver(ConsentFormSchema);

const findConsent = (consents: ConsentList, type: Consent["type"], provider: string | null = null) =>
  consents.items.find((item) => item.type === type && item.provider === provider);
const isGranted = (consent: Consent | undefined) => consent?.status === "granted";

type ConsentStepProps = { documents: LegalDocuments; onSaved: (onboarding: Onboarding) => void };

export function ConsentStep(props: ConsentStepProps) {
  const { data, error, isFetching, refetch } = useConsents();
  if (data === undefined) {
    return error
      ? <ErrorState title="Persetujuan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
      : <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat persetujuan…</span><Skeleton className="h-96 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div>;
  }

  // Never record consent to a text that this page does not show.
  const { documents } = props;
  const { privacy_notice, disclaimer, ai_processing } = data.documentVersions;
  if (documents.privacy_notice.version !== privacy_notice || documents.privacy_notice.version !== ai_processing || documents.disclaimer.version !== disclaimer) {
    return (
      <ErrorState
        title="Teks persetujuan sudah diperbarui"
        description="Halaman ini masih menampilkan versi lama. Muat ulang untuk membaca versi yang berlaku. Kalau pesan ini tetap muncul, aplikasi web Iuno perlu diperbarui."
        onRetry={() => window.location.reload()}
      />
    );
  }
  return <ConsentFields {...props} consents={data} />;
}

function ConsentFields({ documents, consents, onSaved }: ConsentStepProps & { consents: ConsentList }) {
  const save = useSaveConsents();
  const { aiProvider } = consents;
  const ai = findConsent(consents, "ai_processing", aiProvider.id);
  const { control, handleSubmit } = useForm<ConsentForm>({
    // The required boxes always start empty. The AI box shows the choice that is on record.
    defaultValues: { privacy_notice: false, disclaimer: false, ai_processing: isGranted(ai) },
    resolver: (values, ...rest) => validate({
      ...values,
      privacy_notice: values.privacy_notice || isGranted(findConsent(consents, "privacy_notice")),
      disclaimer: values.disclaimer || isGranted(findConsent(consents, "disclaimer")),
    }, ...rest),
  });

  function submit(form: ConsentForm) {
    const changes: RecordConsent[] = REQUIRED
      .filter(({ type }) => !isGranted(findConsent(consents, type)))
      .map(({ type }) => ({ type, granted: true, documentVersion: documents[type].version }));
    if (form.ai_processing !== isGranted(ai)) {
      const target = { type: "ai_processing", provider: aiProvider.id } as const;
      changes.push(form.ai_processing ? { ...target, granted: true, documentVersion: documents.privacy_notice.version } : { ...target, granted: false });
    }
    save.mutate(changes, { onSuccess: onSaved });
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void handleSubmit(submit)(event)}>
      {REQUIRED.map(({ type, title, agreement }) => (
        <DocumentCard key={type} title={title} document={documents[type]} consent={findConsent(consents, type)}>
          <ConsentCheckbox control={control} name={type} label={agreement} disabled={save.isPending} required />
        </DocumentCard>
      ))}

      <section aria-labelledby="ai-consent" className="grid gap-4 rounded-xl border border-border p-5 sm:p-6">
        <div className="grid gap-2">
          <h2 id="ai-consent" className="m-0 font-display text-2xl font-normal tracking-title">Penjelasan dari AI <span className="font-sans text-sm tracking-normal text-muted-foreground">(opsional)</span></h2>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">Dengan izin ini, Iuno boleh mengirim data yang diperlukan ke {aiProvider.name} untuk menjelaskan rekomendasi dan menjawab pertanyaanmu di Assistant. Nama akun, email, dan transaksi satu per satu tidak ikut. Tanpa izin ini, semua perhitungan tetap berjalan, tetapi Assistant tidak bisa menjawab.</p>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">Data itu berisi nominal seperti kas bebas dan dana daruratmu. Pertanyaan di Assistant juga membawa nama tujuanmu, kecuali kamu mematikannya. Jurnal butuh izin tersendiri. Izin ini bisa kamu cabut kapan saja, dan setelah itu tidak ada lagi yang dikirim.</p>
        </div>
        {aiProvider.notice !== null && <p className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" /><span>{aiProvider.notice}</span></p>}
        <ConsentCheckbox control={control} name="ai_processing" label={`Saya mengizinkan pemrosesan oleh ${aiProvider.name}.`} disabled={save.isPending} />
      </section>

      <StepActions pending={save.isPending} error={save.error === null ? null : describeApiError(save.error)}>
        <Button type="submit" size="lg" disabled={save.isPending}>{save.isPending ? "Menyimpan…" : "Simpan dan lanjutkan"}</Button>
      </StepActions>
    </form>
  );
}

/** The whole text, and either the checkbox or when it was agreed to. */
function DocumentCard({ title, document, consent, children }: { title: string; document: LegalDocument; consent: Consent | undefined; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-4 rounded-xl border border-border bg-panel p-5 sm:p-6">
      <h2 id={id} className="m-0 font-display text-2xl font-normal tracking-title">{title}</h2>
      {/* Focusable, so it also scrolls with the keyboard. */}
      <div
        role="region"
        aria-label={`Isi ${title}`}
        tabIndex={0}
        className="max-h-80 overflow-y-auto rounded-md border border-border bg-on-moon/60 px-4 text-sm leading-relaxed text-moon-halo [&_blockquote]:m-0 [&_blockquote]:border-l-2 [&_blockquote]:border-warning [&_blockquote]:pl-4 [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-strong [&_h3]:text-foreground [&_li]:my-1.5 [&_p]:my-4 [&_p]:whitespace-pre-line [&_strong]:font-strong [&_strong]:text-foreground [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-5"
      >
        {document.content}
      </div>
      {isGranted(consent)
        ? <p className="m-0 flex items-center gap-2 text-sm text-positive"><Icon name="check" className="size-4 shrink-0" />Kamu sudah menyetujui versi {document.version} pada {formatDate(consent?.recordedAt)}.</p>
        : children}
    </section>
  );
}

function ConsentCheckbox({ control, name, label, ...props }: { control: Control<ConsentForm>; name: keyof ConsentForm; label: string; disabled: boolean; required?: boolean }) {
  const id = useId();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field: { value, onChange, onBlur, ref }, fieldState: { error } }) => (
        <div className="grid gap-2">
          <div className="flex items-start gap-3">
            <Checkbox id={id} ref={ref} checked={value} onCheckedChange={(checked) => onChange(checked === true)} onBlur={onBlur} aria-invalid={error !== undefined} aria-describedby={error && `${id}-error`} {...props} />
            <label htmlFor={id} className="cursor-pointer text-sm leading-relaxed">{label}</label>
          </div>
          {error && <p id={`${id}-error`} className="m-0 pl-8 text-sm text-negative">{error.message}</p>}
        </div>
      )}
    />
  );
}

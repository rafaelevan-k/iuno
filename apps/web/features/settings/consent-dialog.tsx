import type { AiRecipient, ConsentType } from "@iuno/contracts";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { LegalText } from "@/components/legal-text";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { describeApiError } from "@/lib/api/errors";
import type { LegalDocument } from "@/lib/legal-documents";
import { showsItself, useRecordConsent } from "@/lib/queries/ai";
import { useConsents } from "@/lib/queries/onboarding";

/** What the user is about to agree to. The two required texts have no provider. */
export type Asked = { type: "privacy_notice" | "disclaimer"; provider: null } | { type: "ai_processing" | "ai_journal_processing"; provider: AiRecipient };

type Wording = { title: string; about: string; explanation?: string; agree: string };

function wordingOf({ type, provider }: Asked): Wording {
  switch (type) {
    case "privacy_notice": return { title: "Setujui pemberitahuan privasi?", about: "Berisi data apa yang disimpan, siapa yang memprosesnya, dan berapa lama.", agree: "Setujui" };
    case "disclaimer": return { title: "Setujui batasan Iuno?", about: "Berisi apa yang bisa dan tidak bisa dilakukan Iuno untukmu.", agree: "Setujui" };
    case "ai_processing": return {
      title: `Izinkan ${provider.name} memproses datamu?`,
      about: `Izin untuk penyedia lain tidak berlaku di sini, jadi ${provider.name} butuh izinnya sendiri.`,
      explanation: `Saat kamu meminta rekomendasi atau bertanya di Assistant, Iuno mengirim data yang diperlukan ke ${provider.name}, termasuk nominal dan nama tujuanmu. Nama akun, email, dan transaksi satu per satu tidak ikut. Izin ini bisa dicabut kapan saja.`,
      agree: `Izinkan ${provider.name}`,
    };
    case "ai_journal_processing": return {
      title: `Izinkan ${provider.name} membaca jurnalmu?`,
      about: "Jurnal butuh izin tersendiri, terpisah dari data keuanganmu.",
      explanation: "Hanya entri yang kamu izinkan satu per satu yang bisa ikut, dan hanya kalau kamu menyalakan jurnal untuk pertanyaan itu di Assistant. Perasaan yang kamu catat tidak pernah dikirim.",
      agree: `Izinkan ${provider.name}`,
    };
  }
}

type ConsentDialogProps = { asked: Asked | null; document: LegalDocument; onAgreed: () => void; onClose: () => void };

/** Asks for one consent, with the text that it is given on. */
export function ConsentDialog({ asked, document, onAgreed, onClose }: ConsentDialogProps) {
  // It keeps its text while it closes.
  const [shown, setShown] = useState({ asked, document });
  if (asked !== null && asked !== shown.asked) setShown({ asked, document });
  return (
    <Dialog open={asked !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {shown.asked && <DialogContent><Consent key={`${shown.asked.type} ${shown.asked.provider?.id}`} asked={shown.asked} document={shown.document} onAgreed={onAgreed} /></DialogContent>}
    </Dialog>
  );
}

const DOCUMENT_NAMES: Record<ConsentType, string> = { privacy_notice: "pemberitahuan privasi", disclaimer: "batasan Iuno", ai_processing: "pemberitahuan privasi", ai_journal_processing: "pemberitahuan privasi" };

function Consent({ asked, document, onAgreed }: { asked: Asked; document: LegalDocument; onAgreed: () => void }) {
  const { data: consents, error, isFetching, refetch } = useConsents();
  const record = useRecordConsent();
  const { type, provider } = asked;
  const { title, about, explanation, agree } = wordingOf(asked);
  // Never record consent to a text that this page does not show.
  const isCurrent = consents?.documentVersions[type] === document.version;
  const text = <LegalText label={`Isi ${DOCUMENT_NAMES[type]}`} className="max-h-60">{document.content}</LegalText>;
  const target = provider === null ? { type } : { type, provider: provider.id };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{about}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 text-sm leading-relaxed">
        {explanation !== undefined && <p className="m-0">{explanation}</p>}
        {provider !== null && provider.notice !== null && <p className="m-0 flex items-start gap-3 rounded-md bg-warning/10 px-4 py-3"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" /><span>{provider.notice}</span></p>}
        {consents !== undefined && isCurrent && (provider === null ? text : (
          <details>
            <summary className="flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline-offset-4 hover:underline">Baca {DOCUMENT_NAMES[type]} versi {document.version}</summary>
            {text}
          </details>
        ))}
        {consents !== undefined && !isCurrent && <p role="alert" className="m-0">{provider === null ? "Teksnya" : "Pemberitahuan privasinya"} sudah diperbarui. Muat ulang halaman ini untuk membaca versi yang berlaku.</p>}
        {(record.error ?? (consents === undefined ? error : null)) !== null && <p role="alert" className="m-0 text-negative">{describeApiError(record.error ?? error)}</p>}
      </div>
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        {consents === undefined && error !== null ? <Button disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button>
          : consents !== undefined && !isCurrent ? <Button onClick={() => window.location.reload()}>Muat ulang</Button>
          : <OnlineButton disabled={consents === undefined || record.isPending} onClick={() => void record.mutateAsync({ ...target, granted: true, documentVersion: document.version }).then(onAgreed, showsItself)}>{record.isPending ? "Menyimpan…" : agree}</OnlineButton>}
      </DialogFooter>
    </>
  );
}

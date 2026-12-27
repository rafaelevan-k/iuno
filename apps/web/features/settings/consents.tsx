import type { AiRecipient, Consent, ConsentList } from "@iuno/contracts";
import { useState } from "react";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import type { LegalDocuments } from "@/lib/legal-documents";
import { showsItself, useAiModels, useRecordConsent } from "@/lib/queries/ai";
import { ConsentDialog, type Asked } from "./consent-dialog";

type Entry = { asked: Asked; consent: Consent | undefined };

const isGranted = (consent: Consent | undefined) => consent?.status === "granted";

/** The two texts, then two for each provider: the one in use, and whoever was ever asked about. */
function entriesOf({ items, aiProvider }: ConsentList, known: readonly AiRecipient[]): Entry[] {
  const find = (type: Consent["type"], provider: string | null) => items.find((item) => item.type === type && item.provider === provider);
  const providers = [...new Set([aiProvider.id, ...items.flatMap(({ provider }) => provider ?? [])])].map((id) => id === aiProvider.id ? aiProvider : known.find((provider) => provider.id === id) ?? { id, name: id, notice: null });
  return [
    ...(["privacy_notice", "disclaimer"] as const).map((type) => ({ asked: { type, provider: null }, consent: find(type, null) })),
    ...providers.flatMap((provider) => (["ai_processing", "ai_journal_processing"] as const).map((type) => ({ asked: { type, provider }, consent: find(type, provider.id) }))),
  ];
}

function describe({ type, provider }: Asked): { title: string; about: string; withoutIt: string } {
  switch (type) {
    case "privacy_notice": return { title: "Pemberitahuan privasi", about: "Dasar dari semua yang disimpan dan dihitung Iuno.", withoutIt: "Rekomendasi baru tidak bisa diminta, dan AI tidak bisa dipakai. Data yang sudah tersimpan tidak terhapus." };
    case "disclaimer": return { title: "Batasan Iuno", about: "Kamu memutuskan setiap transaksi sendiri, dan hasilnya tidak dijamin.", withoutIt: "Rekomendasi baru tidak bisa diminta." };
    case "ai_processing": return { title: `AI dari ${provider.name}`, about: "Menerima data yang diperlukan untuk menjelaskan rekomendasi dan menjawab di Assistant.", withoutIt: `${provider.name} tidak menerima data lagi, jadi Assistant tidak bisa menjawab dengannya dan rekomendasi dijelaskan tanpa AI. Yang sudah terkirim tidak bisa ditarik kembali.` };
    case "ai_journal_processing": return { title: `Jurnal untuk ${provider.name}`, about: "Entri yang kamu izinkan boleh ikut di pertanyaan ke Assistant.", withoutIt: `Jurnalmu tidak bisa ikut lagi di pertanyaan ke ${provider.name}. Yang sudah terkirim tidak bisa ditarik kembali.` };
  }
}

/** The one that has to be there first, when it is not. */
function missingBefore({ type, provider }: Asked, entries: readonly Entry[]): string | null {
  const needs = type === "ai_processing" ? "privacy_notice" : type === "ai_journal_processing" ? "ai_processing" : null;
  const before = needs && entries.find(({ asked }) => asked.type === needs && (needs === "privacy_notice" || asked.provider?.id === provider?.id));
  return before && !isGranted(before.consent) ? describe(before.asked).title : null;
}

/** What else ends with it, as the API does it. */
const endsToo = ({ type, provider }: Asked, entries: readonly Entry[]) => entries
  .filter(({ asked, consent }) => isGranted(consent) && asked.provider !== null && (type === "privacy_notice" || (type === "ai_processing" && asked.type === "ai_journal_processing" && asked.provider.id === provider.id)))
  .map(({ asked }) => describe(asked).title);

const STATUS = {
  granted: { label: "Disetujui", variant: "positive" },
  outdated: { label: "Teksnya berubah", variant: "warning" },
  withdrawn: { label: "Dicabut", variant: "neutral" },
  not_given: { label: "Belum diberikan", variant: "neutral" },
} as const;

/** Every consent with what it is for, and the way to take it back or give it again. */
export function Consents({ consents, documents }: { consents: ConsentList; documents: LegalDocuments }) {
  const models = useAiModels();
  const [asking, setAsking] = useState<Asked | null>(null);
  const [withdrawing, setWithdrawing] = useState<Asked | null>(null);
  const entries = entriesOf(consents, models.data?.items.map(({ provider }) => provider) ?? []);
  const document = asking?.type === "disclaimer" ? documents.disclaimer : documents.privacy_notice;

  return (
    <>
      <ul className="m-0 grid list-none gap-0 rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
        {entries.map(({ asked, consent }) => {
          const { title, about, withoutIt } = describe(asked);
          const status = consent?.status ?? "not_given";
          const missing = missingBefore(asked, entries);
          return (
            <li key={`${asked.type} ${asked.provider?.id}`} className="grid gap-3 border-t border-border py-5 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-x-6">
              <div className="grid min-w-0 gap-1.5 text-sm leading-relaxed">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><h3 className="m-0 text-sm font-strong wrap-anywhere">{title}</h3><Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge></div>
                <p className="m-0 text-muted-foreground">{about}</p>
                {consent?.recordedAt && <p className="m-0 text-xs text-muted-foreground">{status === "withdrawn" ? "Dicabut" : `Versi ${consent.documentVersion}, disetujui`} <DateTime value={consent.recordedAt} /></p>}
                {status === "granted" ? <p className="m-0"><span className="font-strong">Kalau dicabut:</span> {withoutIt}</p>
                  : status === "outdated" ? <p className="m-0">Teksnya berubah sejak itu, jadi persetujuanmu belum berlaku lagi.</p>
                  : asked.provider === null && <p className="m-0">Selama belum disetujui, rekomendasi baru tidak bisa diminta.</p>}
              </div>
              {status === "granted" ? <OnlineButton variant="ghost" className="justify-self-start" aria-label={`Cabut persetujuan ${title}`} onClick={() => setWithdrawing(asked)}>Cabut</OnlineButton>
                : missing !== null ? <p className="m-0 max-w-52 text-xs leading-relaxed text-muted-foreground sm:py-2.5 sm:text-right">Setujui “{missing}” dulu.</p>
                : <OnlineButton variant="secondary" className="justify-self-start" aria-label={`${status === "withdrawn" ? "Setujui lagi" : "Baca dan setujui"}: ${title}`} onClick={() => setAsking(asked)}>{status === "withdrawn" ? "Setujui lagi" : "Baca dan setujui"}</OnlineButton>}
            </li>
          );
        })}
      </ul>
      <ConsentDialog asked={asking} document={document} onClose={() => setAsking(null)} onAgreed={() => { if (asking !== null) toast.success(`${describe(asking).title} disetujui`); setAsking(null); }} />
      <WithdrawDialog asked={withdrawing} alsoEnds={withdrawing === null ? [] : endsToo(withdrawing, entries)} onClose={() => setWithdrawing(null)} />
    </>
  );
}

function WithdrawDialog({ asked, alsoEnds, onClose }: { asked: Asked | null; alsoEnds: readonly string[]; onClose: () => void }) {
  // It keeps its text while it closes.
  const [shown, setShown] = useState({ asked, alsoEnds });
  if (asked !== null && asked !== shown.asked) setShown({ asked, alsoEnds });
  return (
    <Dialog open={asked !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {shown.asked && <DialogContent><Withdraw key={`${shown.asked.type} ${shown.asked.provider?.id}`} asked={shown.asked} alsoEnds={shown.alsoEnds} onDone={onClose} /></DialogContent>}
    </Dialog>
  );
}

function Withdraw({ asked, alsoEnds, onDone }: { asked: Asked; alsoEnds: readonly string[]; onDone: () => void }) {
  const record = useRecordConsent();
  const { title, withoutIt } = describe(asked);
  function withdraw() {
    if (record.isPending) return;
    record.mutateAsync({ type: asked.type, ...(asked.provider === null ? {} : { provider: asked.provider.id }), granted: false }).then(() => { toast.success(`Persetujuan ${title} dicabut`); onDone(); }, showsItself);
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Cabut persetujuan {title}?</DialogTitle>
        <DialogDescription>{withoutIt}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 text-sm leading-relaxed">
        {alsoEnds.length > 0 && <><p className="m-0">Ini ikut dicabut, dan tidak kembali sendiri kalau nanti kamu setujui lagi:</p><ul className="m-0 grid list-disc gap-1 pl-5 marker:text-muted-foreground">{alsoEnds.map((name) => <li key={name}>{name}</li>)}</ul></>}
        {record.error !== null && <p role="alert" className="m-0 text-negative">{describeApiError(record.error)}</p>}
      </div>
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <OnlineButton variant="destructive" aria-disabled={record.isPending} onClick={withdraw}>{record.isPending ? "Mencabut…" : "Cabut"}</OnlineButton>
      </DialogFooter>
    </>
  );
}

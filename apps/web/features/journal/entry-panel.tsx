import type { JournalEntry } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { PendingBadge, PendingNotice } from "@/features/sync/pending-notice";
import { recommendationPage } from "@/features/recommendations/request-address";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { behaviorTab } from "@/lib/behavior-address";
import { EMOTION_LABELS } from "@/lib/emotions";
import { formatDate, todayInJakarta } from "@/lib/format";
import type { PendingEntry } from "@/lib/offline/pending";
import { describeRecommendation, describeTransaction } from "./entry-links";

export const isDue = ({ reviewOn }: Pick<JournalEntry, "reviewOn">) => reviewOn !== null && reviewOn <= todayInJakarta();

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="grid gap-2 border-t border-border pt-5"><h3 id={id} className="m-0 text-xs font-normal text-muted-foreground">{title}</h3>{children}</section>;
}

const text = "m-0 text-sm leading-relaxed whitespace-pre-line wrap-anywhere";
const link = "inline-flex min-h-touch items-center text-sm text-iuno-blue-soft underline-offset-4 wrap-anywhere hover:underline";

type EntryPanelProps = { entry: JournalEntry; /** What was changed about it and is not on the server yet. */ pending: PendingEntry | undefined; removing: boolean; onEdit: () => void; onRemove: () => void };

/** Everything of one entry. Nothing can be changed here. */
export function EntryPanel({ entry, pending, removing, onEdit, onRemove }: EntryPanelProps) {
  const { thesis, expectation, emotion, reviewOn, instrument, transaction, recommendation, aiAllowed, createdAt, updatedAt } = entry;
  return (
    <>
      <DrawerHeader>
        <DrawerTitle>Jurnal</DrawerTitle>
        <DrawerDescription>Ditulis <DateTime value={createdAt} />{updatedAt !== createdAt && <>, diubah <DateTime value={updatedAt} /></>}</DrawerDescription>
      </DrawerHeader>
      {pending && <PendingNotice item={pending} />}
      <Section title="Tesis"><p className={text}>{thesis}</p></Section>
      {expectation !== null && <Section title="Ekspektasi"><p className={text}>{expectation}</p></Section>}
      {emotion !== null && <Section title="Perasaan"><p className={text}>{EMOTION_LABELS[emotion]}</p></Section>}
      {reviewOn !== null && (
        <Section title="Tinjau lagi">
          <p className={text}>{formatDate(reviewOn)}</p>
          {isDue(entry) && <p className="m-0 text-sm leading-relaxed text-muted-foreground">Sudah waktunya. Isi tinjauannya di <Link href={behaviorTab("reviews")} className="text-iuno-blue-soft underline underline-offset-4">tab Tinjauan</Link>.</p>}
        </Section>
      )}
      {(instrument ?? transaction ?? recommendation) !== null && (
        <Section title="Tentang">
          {instrument !== null && <Link href={`/explore/${instrument.id}`} className={link}>{instrument.name}, {ASSET_CLASS_LABELS[instrument.assetClass]}</Link>}
          {transaction !== null && <p className={text}>{describeTransaction(transaction)}</p>}
          {recommendation !== null && <Link href={recommendationPage(recommendation.id)} className={link}>Rekomendasi: {describeRecommendation(recommendation)}</Link>}
        </Section>
      )}
      <Section title="Izin AI"><p className={text}>{aiAllowed ? "AI boleh membaca entri ini saat kamu meminta analisis yang memakai jurnal." : "AI tidak boleh membaca entri ini."}</p></Section>
      {pending?.status !== "conflict" && (
        <DrawerFooter className="mt-auto border-t border-border pt-5">
          {pending?.kind !== "delete" && <Button variant="destructive" disabled={removing} onClick={onRemove}>{removing ? "Menghapus…" : "Hapus"}</Button>}
          <Button variant="secondary" disabled={removing} onClick={onEdit}>Ubah</Button>
        </DrawerFooter>
      )}
    </>
  );
}

export const entryButtonId = (id: string) => `journal-${id}`;

/** The day, large, as on the page of a diary. The full date stands in the text. */
function DayMark({ value }: { value: string }) {
  const [day, month] = (formatDate(value) ?? "").split(" ");
  return <span aria-hidden="true" className="hidden w-14 shrink-0 justify-items-center gap-0.5 rounded-lg bg-crater py-2 shadow-lit transition-colors group-hover:bg-night-raised xs:grid"><span className="text-xl leading-none font-semibold tabular-nums">{day}</span><span className="text-xs text-muted-foreground">{month}</span></span>;
}

/** An entry in the list, shortened. The whole card opens it. */
export function EntryCard({ entry, pending, onOpen }: { entry: JournalEntry; pending: PendingEntry | undefined; onOpen: () => void }) {
  const { id, thesis, emotion, reviewOn, instrument, aiAllowed, createdAt } = entry;
  return (
    <li className="group relative flex items-start gap-4 rounded-xl bg-card p-4 shadow-lit transition-colors hover:bg-crater xs:p-5 sm:gap-6 sm:p-6">
      <DayMark value={createdAt} />
      <div className="grid min-w-0 flex-1 justify-items-start gap-3">
        <button type="button" id={entryButtonId(id)} data-slot="journal-entry" aria-haspopup="dialog" onClick={onOpen} className="line-clamp-3 cursor-pointer rounded-xs bg-transparent p-0 text-left text-lg leading-relaxed whitespace-pre-line text-foreground wrap-anywhere after:absolute after:inset-0 after:rounded-xl">{thesis}</button>
        <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"><DateTime value={createdAt} />{instrument !== null && <span className="wrap-anywhere">{instrument.name}</span>}</p>
        {(emotion !== null || reviewOn !== null || aiAllowed || pending) && (
          <p className="m-0 flex flex-wrap gap-2">
            {pending && <PendingBadge item={pending} />}
            {emotion !== null && <Badge variant="neutral">{EMOTION_LABELS[emotion]}</Badge>}
            {reviewOn !== null && <Badge variant={isDue(entry) ? "default" : "neutral"}><Icon name="clock" />{isDue(entry) ? "Perlu ditinjau sejak" : "Tinjau"} {formatDate(reviewOn)}</Badge>}
            {aiAllowed && <Badge variant="neutral"><Icon name="spark" />Boleh dibaca AI</Badge>}
          </p>
        )}
      </div>
    </li>
  );
}

"use client";

import type { OutcomeReview } from "@iuno/contracts";
import Link from "next/link";
import { useId, useState } from "react";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { BackLink } from "@/components/page-header";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { recommendationPage } from "@/features/recommendations/request-address";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { behaviorTab, journalEntryPage } from "@/lib/behavior-address";
import { formatDate } from "@/lib/format";
import { useReview } from "@/lib/queries/reviews";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { cn } from "@/lib/utils";
import { Outcomes } from "./outcomes";
import { PostponeForm } from "./postpone-dialog";
import { ProcessChecks } from "./process-checks";
import { FIRST_ANSWER, ReviewForm } from "./review-form";
import { sourceOf, THESES, titleOf } from "./review-texts";

const REVIEWS = behaviorTab("reviews");
const ANSWERS = "review-answers";
const CHANGE = "change-answers";
const POSTPONE = "postpone-review";

export default function ReviewPage({ id }: { id: string }) {
  const { data, error, isFetching, refetch } = useReview(id);
  if (data !== undefined) return <Detail review={data} />;
  if (error === null) return <PageSkeleton shape="detail" />;
  if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") {
    return <EmptyState as="h1" icon="search" title="Tinjauan tidak ditemukan" description="Tinjauannya hilang kalau entri jurnalnya dihapus atau tanggal tinjaunya dikosongkan." action={<Button asChild variant="secondary"><Link href={REVIEWS}>Lihat semua tinjauan</Link></Button>} />;
  }
  return <ErrorState as="h1" title="Tinjauan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
}

/** `raised` for the part to fill in. */
function Section({ title, about, raised = false, children }: { title: string; about?: string; raised?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("grid min-w-0 content-start gap-5", raised && "rounded-xl bg-card p-5 shadow-lit sm:p-7")}>
      <div className="grid gap-2">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        {about && <p className="m-0 text-sm leading-relaxed text-muted-foreground">{about}</p>}
      </div>
      {children}
    </section>
  );
}

const link = "inline-flex min-h-touch items-center text-sm text-iuno-blue-soft underline-offset-4 wrap-anywhere hover:underline";

function Detail({ review }: { review: OutcomeReview }) {
  const { status, dueOn, isDue, completedAt, reasoning, source, instrument, recommendation, process, outcomes, score, answers } = review;
  /** Stays open when somebody answers from somewhere else, so that nothing typed here is lost. */
  const [answering, setAnswering] = useState(answers === null);
  const [postponing, setPostponing] = useState(false);
  const focus = useFocusAfterRender();
  const writtenOn = source.type === "journal_entry" ? source.writtenOn : source.decidedOn;
  return (
    <div className="grid gap-12 *:max-w-[820px]">
      <header className="grid gap-4">
        <BackLink href={REVIEWS}>Semua tinjauan</BackLink>
        <p className="m-0 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <Badge variant="neutral">{sourceOf(review)}</Badge>
          {status === "open" ? <span>{isDue ? "Bisa diisi sejak" : "Dijadwalkan"} {formatDate(dueOn)}</span> : <span>Diisi <DateTime value={completedAt} /></span>}
        </p>
        <h1 className="m-0 max-w-[30ch] text-[clamp(1.625rem,1.3rem+1.4vw,2.25rem)] leading-[1.2] font-semibold tracking-hero text-pretty wrap-anywhere">Tinjau keputusan: {titleOf(review)}</h1>
        {status === "open" && <Button id={POSTPONE} variant="secondary" className="justify-self-start" onClick={() => setPostponing(true)}><Icon name="clock" />Tunda</Button>}
      </header>

      <Section title="Alasanmu waktu itu" about={`Ditulis ${formatDate(writtenOn)}.`}>
        <p className="m-0 max-w-[62ch] border-l-2 border-iuno-blue-soft/35 pl-5 text-lg leading-relaxed whitespace-pre-line wrap-anywhere">{reasoning ?? "Alasannya belum bisa dibuka karena kunci jurnal tidak ada di server Iuno."}</p>
        <p className="m-0 flex flex-wrap gap-x-6">
          {source.type === "journal_entry" && <Link href={journalEntryPage(source.journalEntryId)} className={link}>Buka jurnal</Link>}
          {recommendation !== null && <Link href={recommendationPage(recommendation.id)} className={link}>Buka rekomendasi</Link>}
          {instrument !== null && <Link href={`/explore/${instrument.id}`} className={link}>Buka {instrument.name}</Link>}
        </p>
      </Section>

      <Section title="Cara memutuskannya" about="Memakai catatan yang berlaku pada hari transaksinya. Untung dan rugi tidak ikut dihitung."><ProcessChecks checks={process} score={score} /></Section>

      <Section raised title={answers === null ? "Isi tinjauan" : "Jawabanmu"}>
        {answers !== null && !answering && (
          <div id={ANSWERS} tabIndex={-1} className="grid gap-5 rounded-md outline-none">
            <Answers answers={answers} />
            {answers.hasLesson && answers.lesson === null
              ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Pelajaranmu belum bisa dibuka karena kunci jurnal tidak ada di server Iuno. Jawabannya bisa diubah lagi setelah kuncinya kembali.</p>
              : <Button id={CHANGE} variant="secondary" className="justify-self-start" onClick={() => { setAnswering(true); focus(() => document.getElementById(FIRST_ANSWER)); }}>Ubah jawaban</Button>}
          </div>
        )}
        {answering && (
          <ReviewForm
            review={review}
            onSaved={() => { setAnswering(false); toast.success("Tinjauan tersimpan"); focus(() => document.getElementById(ANSWERS)); }}
            onCancel={answers === null ? undefined : () => { setAnswering(false); focus(() => document.getElementById(CHANGE)); }}
          />
        )}
      </Section>

      <Section title="Hasilnya sejauh ini" about="Terpisah dari cara memutuskannya. Untung tidak membuktikan keputusannya baik, dan rugi tidak membuktikan keputusannya buruk."><Outcomes outcomes={outcomes} /></Section>

      <Dialog open={postponing} onOpenChange={setPostponing}>
        <DialogContent onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={(event) => { event.preventDefault(); document.getElementById(POSTPONE)?.focus(); }}>
          <PostponeForm review={review} onSaved={(date) => { setPostponing(false); toast.success("Tinjauan ditunda", `Dijadwalkan lagi ${formatDate(date)}.`); }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Answers({ answers: { thesisStatus, triggersChecked, lesson } }: { answers: NonNullable<OutcomeReview["answers"]> }) {
  const rows = [
    ["Alasanmu", THESES[thesisStatus].label],
    ["Hal yang bisa membatalkannya", triggersChecked ? "Sudah diperiksa" : "Belum diperiksa"],
    ...(lesson === null ? [] : [["Pelajaran", lesson]]),
  ];
  return (
    <dl className="m-0 grid gap-4">
      {rows.map(([term, value]) => <div key={term} className="grid gap-1"><dt className="text-xs text-muted-foreground">{term}</dt><dd className="m-0 text-sm leading-relaxed whitespace-pre-line wrap-anywhere">{value}</dd></div>)}
    </dl>
  );
}

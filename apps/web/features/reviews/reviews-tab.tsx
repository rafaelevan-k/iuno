import type { DecisionQuality, OutcomeReviewItem, OutcomeReviewStatus } from "@iuno/contracts";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CONFIDENCE_LABELS } from "@/components/data/status";
import { DateTime } from "@/components/data/values";
import { reviewPage } from "@/lib/behavior-address";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import { useDecisionQuality, useReviews } from "@/lib/queries/reviews";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { CHECKS, describeScore, sourceOf, THESES, titleOf } from "./review-texts";

const heading = "m-0 font-display text-2xl font-normal tracking-title";
const text = "m-0 max-w-[680px] text-sm leading-relaxed text-muted-foreground";
const linkId = (id: string) => `review-${id}`;

/** Decisions to look back on, and how well they were made. */
export function ReviewsTab() {
  return (
    <div className="grid gap-10">
      <section aria-labelledby="open-reviews" className="grid gap-5">
        <div className="grid gap-2">
          <h2 id="open-reviews" className={heading}>Perlu ditinjau</h2>
          <p className={text}>Tengok lagi keputusan lamamu: bagaimana keputusan itu dibuat, dan terpisah dari itu, apa hasilnya.</p>
        </div>
        <ReviewList status="open" label="Tinjauan yang belum diisi" empty={<EmptyState icon="clock" title="Tidak ada tinjauan yang menunggu" description="Isi tanggal tinjau saat menulis jurnal, atau tunda sebuah rekomendasi. Tinjauannya muncul di sini." />} />
      </section>
      <Quality />
      <section aria-labelledby="completed-reviews" className="grid gap-5">
        <h2 id="completed-reviews" className={heading}>Sudah diisi</h2>
        <ReviewList status="completed" label="Tinjauan yang sudah diisi" empty={<p className={text}>Tinjauan yang selesai kamu isi tersimpan di sini.</p>} />
      </section>
    </div>
  );
}

function ReviewList({ status, label, empty }: { status: OutcomeReviewStatus; label: string; empty: React.ReactNode }) {
  const { data, error, isFetching, isFetchingNextPage, isFetchNextPageError, hasNextPage, fetchNextPage, refetch } = useReviews(status);
  const focusAfterRender = useFocusAfterRender();
  const items = data?.pages.flatMap((page) => page.items);

  async function loadMore() {
    const before = items?.length ?? 0;
    const { data: loaded } = await fetchNextPage();
    const next = loaded?.pages.flatMap((page) => page.items)[before];
    // Where the reading goes on; the button may be gone.
    if (next) focusAfterRender(() => document.getElementById(linkId(next.id)));
  }

  return (
    <>
      {error && !isFetchNextPageError && <ErrorState as="h3" title={items ? "Tinjauan terbaru belum dapat dimuat" : "Tinjauan belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {items === undefined ? !error && <ContentSkeleton shape="rows" /> : items.length === 0 ? empty : <ul aria-label={label} className="m-0 grid list-none gap-3 p-0">{items.map((review) => <ReviewCard key={review.id} review={review} />)}</ul>}
      {isFetchNextPageError && <ErrorState as="h3" title="Tinjauan berikutnya belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void (error instanceof IunoApiError && error.code === "INVALID_CURSOR" ? refetch() : loadMore())} />}
      {hasNextPage && !isFetchNextPageError && <Button variant="secondary" className="justify-self-center" disabled={isFetchingNextPage} onClick={() => void loadMore()}>{isFetchingNextPage ? "Memuat…" : "Muat berikutnya"}</Button>}
    </>
  );
}

function ReviewCard({ review }: { review: OutcomeReviewItem }) {
  const { id, status, dueOn, isDue, completedAt, reasoning, score } = review;
  return (
    <li className="relative grid gap-3 rounded-xl border border-border bg-panel p-4 transition-colors hover:bg-white/2 xs:p-5">
      <p className="m-0 text-xs text-muted-foreground">{sourceOf(review)}</p>
      <h3 className="m-0 text-base font-strong wrap-anywhere"><Link id={linkId(id)} href={reviewPage(id)} className="[--touch-min:0] after:absolute after:inset-0 hover:underline underline-offset-4">{titleOf(review)}</Link></h3>
      {reasoning !== null && <p className="m-0 line-clamp-2 text-sm leading-relaxed text-muted-foreground wrap-anywhere">{reasoning}</p>}
      <p className="m-0 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {status === "open"
          ? <Badge variant={isDue ? "default" : "neutral"}><Icon name="clock" />{isDue ? "Bisa diisi sejak" : "Mulai"} {formatDate(dueOn)}</Badge>
          : <>{score !== null && <Badge>Proses {CONFIDENCE_LABELS[score.level].toLowerCase()} · {score.met} dari {score.assessed}</Badge>}<span>Diisi <DateTime value={completedAt} /></span></>}
      </p>
    </li>
  );
}

function Quality() {
  const { data, error, isFetching, refetch } = useDecisionQuality();
  return (
    <section aria-labelledby="decision-quality" className="grid gap-5">
      <div className="grid gap-2">
        <h2 id="decision-quality" className={heading}>Kualitas proses</h2>
        <p className={text}>Yang dinilai hanya hal yang bisa kamu kendalikan. Untung dan rugi tidak ikut dihitung.</p>
      </div>
      {error && <ErrorState as="h3" title="Ringkasan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {data === undefined ? !error && <ContentSkeleton shape="rows" /> : data.completed === 0 ? <p className={text}>Ringkasannya muncul setelah kamu mengisi tinjauan pertama.</p> : <QualityFacts quality={data} />}
    </section>
  );
}

function QualityFacts({ quality: { score, scored, minimumScored, completed, since, checks, theses } }: { quality: DecisionQuality }) {
  return (
    <div className="grid gap-6 rounded-xl border border-border bg-panel p-4 xs:p-5 sm:p-6">
      <div className="grid gap-1">
        {score === null
          ? <p className="m-0 leading-relaxed">Nilai keseluruhan muncul setelah {minimumScored} tinjauan punya nilai. Sekarang ada {scored}.</p>
          : <><p className="m-0 font-display text-3xl">{CONFIDENCE_LABELS[score.level]}</p><p className="m-0 text-sm">{describeScore(score)}</p></>}
        <p className="m-0 text-xs text-muted-foreground">Dari {completed} tinjauan yang diisi sejak {formatDate(since)}.</p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Counts title="Pemeriksaan" rows={checks.map(({ check, met, assessed }) => ({ name: CHECKS[check], value: assessed === 0 ? "Belum dinilai" : `${met} dari ${assessed}` }))} />
        <Counts title="Alasanmu saat ditinjau" rows={(["holds", "changed", "broken"] as const).map((status) => ({ name: THESES[status].label, value: String(theses[status]) }))} />
      </div>
    </div>
  );
}

function Counts({ title, rows }: { title: string; rows: { name: string; value: string }[] }) {
  return (
    <div className="grid content-start gap-2">
      <h3 className="m-0 text-xs font-normal text-muted-foreground">{title}</h3>
      <dl className="m-0">
        {rows.map(({ name, value }) => <div key={name} className="flex items-baseline justify-between gap-4 border-t border-border py-2.5 text-sm first:border-t-0"><dt>{name}</dt><dd className="m-0 text-right text-muted-foreground tabular-nums">{value}</dd></div>)}
      </dl>
    </div>
  );
}

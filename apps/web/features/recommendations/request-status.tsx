"use client";

import type { Recommendation, RecommendationJob } from "@iuno/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { SkeletonText } from "@/components/ui/skeleton";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { HOME } from "@/lib/auth/redirect";
import { formatDateTime } from "@/lib/format";
import { useCancelRequest, useRecommendation, useRecommendationJob, useRetryRequest, useWatchAfterLeaving } from "@/lib/queries/recommendations";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { describeProgress, STAGES, type Progress } from "./progress";
import { recommendationPage, REQUEST_PAGE, requestStatusPage } from "./request-address";
import { StageList } from "./stage-list";

export default function RequestStatus({ id }: { id: string }) {
  const { data, error, isFetching, refetch } = useRecommendationJob(id);
  useWatchAfterLeaving(id);
  if (data === undefined) {
    if (error === null) return <ContentSkeleton shape="overview" />;
    if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") return <EmptyState as="h1" icon="search" title="Permintaan tidak ditemukan" description="Alamatnya mungkin keliru, atau permintaannya sudah dihapus." action={<NewRequest />} />;
    return <ErrorState as="h1" title="Permintaan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
  }
  return <Status job={data} connectionError={error} />;
}

function Status({ job, connectionError }: { job: RecommendationJob; connectionError: Error | null }) {
  const router = useRouter();
  const { id, status, recommendationId } = job;
  const recommendation = useRecommendation(recommendationId);
  const cancel = useCancelRequest();
  const retry = useRetryRequest();
  const keyFor = useIdempotencyKey();
  const heading = useRef<HTMLHeadingElement>(null);
  const progress = describeProgress(job);
  const isOver = job.completedAt !== null;
  const { title, text } = describe(job, progress, recommendation.data);

  // The button that had the focus is gone once the request is over.
  const wasOver = useRef(isOver);
  useEffect(() => {
    if (isOver && !wasOver.current && document.activeElement === document.body) heading.current?.focus();
    wasOver.current = isOver;
  }, [isOver]);

  const failure = cancel.error ?? retry.error ?? (isOver ? recommendation.error : null);
  return (
    <section aria-labelledby="status-heading" className="grid max-w-[760px] gap-6">
      <header className="grid gap-3">
        <h1 ref={heading} tabIndex={-1} id="status-heading" className="m-0 text-page font-strong tracking-title outline-none">{title}</h1>
        {/* Always there, so a screen reader notices every change. */}
        <p role="status" className="m-0 text-base leading-relaxed">{text ?? <><span className="sr-only">Memuat hasilnya…</span><SkeletonText like="Pertimbangkan membeli reksa dana pasar uang sebesar Rp 1.000.000." /></>}</p>
        <p className="m-0 text-sm text-muted-foreground">Diminta {formatDateTime(job.requestedAt)}{job.completedAt !== null && `, berakhir ${formatDateTime(job.completedAt)}`}.</p>
      </header>

      {recommendation.data?.action === "INSUFFICIENT_DATA" && (
        <ul aria-label="Yang kurang" className="m-0 grid list-none gap-2 rounded-xl bg-warning/10 p-5 text-sm leading-relaxed">
          {recommendation.data.reasons.map((reason) => <li key={`${reason.code} ${reason.text}`} className="wrap-anywhere">{reason.text}</li>)}
        </ul>
      )}
      <StageList stages={progress.stages} />

      {!isOver && connectionError !== null && <p role="alert" className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="offline" className="mt-0.5 size-4 shrink-0 text-warning" /><span>Status terbaru belum dapat dimuat. Iuno mencoba lagi sendiri, dan analisisnya tetap berjalan.</span></p>}
      {failure && <p role="alert" className="m-0 text-sm leading-relaxed text-negative">{describeApiError(failure)}{retry.error instanceof IunoApiError && (retry.error.code === "PROFILE_INCOMPLETE" || retry.error.code === "VALIDATION_ERROR") && " Buat permintaan baru untuk melihat apa yang perlu diubah."}</p>}

      <div className="flex flex-wrap items-center gap-3">
        {!isOver && <>
          <Button asChild><Link href={HOME}>Lanjutkan di latar belakang</Link></Button>
          <OnlineButton variant="secondary" disabled={cancel.isPending} onClick={() => cancel.mutate({ id, idempotencyKey: keyFor({ cancel: id }) })}>{cancel.isPending ? "Membatalkan…" : "Batalkan"}</OnlineButton>
        </>}
        {(status === "failed" || status === "cancelled") && (
          <OnlineButton
            disabled={retry.isPending || retry.isSuccess}
            onClick={() => retry.mutate({ id, idempotencyKey: keyFor({ retry: id }) }, { onSuccess: (next) => router.replace(requestStatusPage(next.id)) })}
          >{retry.isPending || retry.isSuccess ? "Mengirim ulang…" : "Coba lagi"}</OnlineButton>
        )}
        {recommendation.error !== null && <Button variant="secondary" disabled={recommendation.isFetching} onClick={() => void recommendation.refetch()}>{recommendation.isFetching ? "Memuat…" : "Muat hasilnya lagi"}</Button>}
        {recommendationId !== null && <Button asChild><Link href={recommendationPage(recommendationId)}>Lihat penjelasan lengkap</Link></Button>}
        {recommendation.data?.action === "INSUFFICIENT_DATA" && <Button asChild variant="secondary"><Link href="/explore">Lengkapi data instrumen</Link></Button>}
        {isOver && <NewRequest />}
      </div>
      {!isOver && <p className="m-0 text-xs leading-relaxed text-muted-foreground">Kamu boleh membuka halaman lain. Iuno memberi tahu kalau analisisnya selesai.</p>}
    </section>
  );
}

const NewRequest = () => <Button asChild variant="secondary"><Link href={REQUEST_PAGE}>Buat permintaan baru</Link></Button>;

const RETRY_REASONS = { timeout: "terlalu lama", error: "mengalami kendala teknis" } as const;

function describe({ status, events }: RecommendationJob, { stages, current, failedAttempts, lastFailure }: Progress, recommendation: Recommendation | undefined): { title: string; /** Null while the result loads. */ text: string | null } {
  switch (status) {
    case "completed":
      if (recommendation === undefined) return { title: "Analisisnya selesai", text: null };
      return { title: recommendation.action === "INSUFFICIENT_DATA" ? "Datanya belum cukup" : "Analisisnya selesai", text: recommendation.summary };
    case "failed": {
      const last = events.at(-1);
      return last?.type === "failed" && last.reason === "timeout"
        ? { title: "Waktunya habis", text: "Analisisnya terlalu lama, jadi dihentikan. Tidak ada hasil yang disimpan. Isianmu masih ada; coba lagi dengan data terbaru." }
        : { title: "Analisisnya gagal", text: "Ada kendala teknis, bukan penilaian atas uang atau instrumenmu. Tidak ada hasil yang disimpan. Isianmu masih ada; coba lagi beberapa saat." };
    }
    case "cancelled":
      return { title: "Permintaan dibatalkan", text: "Tidak ada hasil yang disimpan. Isianmu masih ada kalau kamu ingin mencobanya lagi." };
    default: {
      const title = "Menyusun rekomendasi";
      const attempt = lastFailure === null ? "" : ` Percobaan ke-${failedAttempts + 1}, karena yang sebelumnya ${RETRY_REASONS[lastFailure]}.`;
      return { title, text: `${current === null ? "Menunggu giliran." : `Tahap ${current} dari ${stages.length}: ${STAGES[stages[current - 1]!.stage].label}.`}${attempt}` };
    }
  }
}

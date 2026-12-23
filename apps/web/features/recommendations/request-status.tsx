"use client";

import type { RecommendationJob } from "@iuno/contracts";
import Link from "next/link";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { formatDateTime } from "@/lib/format";
import { useRecommendationJob } from "@/lib/queries/recommendations";
import { REQUEST_PAGE } from "./request-address";

const STATUSES: Record<RecommendationJob["status"], string> = {
  pending: "Permintaanmu sudah diterima dan menunggu giliran.",
  evaluating: "Iuno sedang memeriksa data, kelayakan, dan skor tiap instrumen.",
  synthesizing: "Iuno sedang menyusun penjelasannya.",
  validating: "Iuno sedang memeriksa hasilnya sebelum ditampilkan.",
  completed: "Analisisnya selesai.",
  failed: "Analisisnya gagal karena kendala teknis. Tidak ada hasil yang disimpan.",
  cancelled: "Permintaan ini dibatalkan.",
};

export default function RequestStatus({ id }: { id: string }) {
  const { data, error, isFetching, refetch } = useRecommendationJob(id);
  if (data === undefined) {
    if (error === null) return <ContentSkeleton shape="overview" />;
    if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") return <EmptyState as="h1" icon="search" title="Permintaan tidak ditemukan" description="Alamatnya mungkin keliru." action={<NewRequest />} />;
    return <ErrorState as="h1" title="Permintaan belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
  }
  return (
    <section aria-labelledby="status-heading" className="grid max-w-[720px] justify-items-start gap-5">
      <h1 id="status-heading" className="m-0 font-display text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-display">Permintaan rekomendasi</h1>
      <p role="status" className="m-0 text-lg leading-relaxed">{STATUSES[data.status]}</p>
      <p className="m-0 text-sm text-muted-foreground">Diminta {formatDateTime(data.requestedAt)}. Kamu boleh meninggalkan halaman ini; prosesnya tetap berjalan.</p>
      {data.completedAt !== null && <NewRequest />}
    </section>
  );
}

const NewRequest = () => <Button asChild variant="secondary"><Link href={REQUEST_PAGE}>Buat permintaan baru</Link></Button>;

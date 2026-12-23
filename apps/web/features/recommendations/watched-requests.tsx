"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { IunoApiError } from "@/lib/api/client";
import { unwatchJob, useRecommendationJob, useWatchedJobs } from "@/lib/queries/recommendations";
import { recommendationPage, requestStatusPage } from "./request-address";

/** Follows the requests whose page the user left, and says when they are over. Render once, around all pages. */
export function WatchedRequests() {
  const { data: ids = [] } = useWatchedJobs();
  return ids.map((id) => <WatchedRequest key={id} id={id} />);
}

function WatchedRequest({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { data: job, error } = useRecommendationJob(id);
  const isGone = error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND";
  const recommendationId = job?.recommendationId ?? null;
  const outcome = job === undefined || job.completedAt === null ? null : job.status;
  useEffect(() => {
    if (outcome === null && !isGone) return;
    unwatchJob(queryClient, id);
    const open = { label: "Lihat", onClick: () => router.push(recommendationId === null ? requestStatusPage(id) : recommendationPage(recommendationId)) };
    if (outcome === "completed") toast.success("Analisis rekomendasimu selesai", undefined, open);
    if (outcome === "failed") toast.error("Analisis rekomendasimu gagal", "Tidak ada hasil yang disimpan.", open);
  }, [queryClient, router, id, recommendationId, outcome, isGone]);
  return null;
}

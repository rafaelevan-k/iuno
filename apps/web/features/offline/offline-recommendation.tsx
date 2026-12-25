"use client";

import { usePathname } from "next/navigation";
import { z } from "zod";
import { PageSkeleton } from "@/components/states/page-skeleton";
import RecommendationPage, { RecommendationMissing } from "@/features/recommendations/recommendation-detail";
import { useHydrated } from "@/lib/use-hydrated";

/** The HTML is the same for every recommendation, so only the address says which one it is. */
export function OfflineRecommendation() {
  const id = z.uuid().safeParse(usePathname().split("/").at(-1)).data;
  if (!useHydrated()) return <PageSkeleton shape="detail" />;
  return id === undefined ? <RecommendationMissing /> : <RecommendationPage id={id} />;
}

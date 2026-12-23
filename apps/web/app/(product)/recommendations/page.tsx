import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import RecommendationHistory from "@/features/recommendations/history";

export const metadata: Metadata = { title: "Rekomendasi" };

export default function RecommendationsPage() {
  // Reading the filter from the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><RecommendationHistory /></Suspense>;
}

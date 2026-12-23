import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import RequestPage from "@/features/recommendations/request-page";

export const metadata: Metadata = { title: "Minta rekomendasi" };

export default function NewRecommendationPage() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="overview" />}><RequestPage /></Suspense>;
}

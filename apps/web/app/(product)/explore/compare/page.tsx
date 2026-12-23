import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Comparison from "@/features/explore/comparison";

export const metadata: Metadata = { title: "Bandingkan instrumen" };

export default function ComparisonPage() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><Comparison /></Suspense>;
}

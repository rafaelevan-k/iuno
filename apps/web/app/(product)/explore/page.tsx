import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Explore from "@/features/explore/explore";

export const metadata: Metadata = { title: "Jelajahi" };

export default function ExplorePage() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><Explore /></Suspense>;
}

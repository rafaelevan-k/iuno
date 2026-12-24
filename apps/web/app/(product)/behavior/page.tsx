import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Journal from "@/features/journal/journal";

export const metadata: Metadata = { title: "Jurnal" };

export default function BehaviorPage() {
  // Reading the filters from the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><Journal /></Suspense>;
}

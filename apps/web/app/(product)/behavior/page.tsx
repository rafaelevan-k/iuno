import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Behavior from "@/features/behavior/behavior";

export const metadata: Metadata = { title: "Jurnal & perilaku" };

export default function BehaviorPage() {
  // Reading the tab from the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><Behavior /></Suspense>;
}

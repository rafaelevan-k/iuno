import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Scenarios from "@/features/scenarios/scenarios";

export const metadata: Metadata = { title: "Simulasi skenario" };

export default function ScenariosPage() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><Scenarios /></Suspense>;
}

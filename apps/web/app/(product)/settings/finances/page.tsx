import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { FinancesPage } from "@/features/settings/profile-page";

export const metadata: Metadata = { title: "Kondisi keuangan" };

export default function Page() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><FinancesPage /></Suspense>;
}

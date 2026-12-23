import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { RiskProfilePage } from "@/features/settings/profile-page";

export const metadata: Metadata = { title: "Profil risiko" };

export default function Page() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="rows" />}><RiskProfilePage /></Suspense>;
}

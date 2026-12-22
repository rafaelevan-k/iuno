import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Portfolio from "@/features/portfolio/portfolio";

export const metadata: Metadata = { title: "Portofolio · Iuno" };

export default function PortfolioPage() {
  // Reading the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="list" />}><Portfolio /></Suspense>;
}

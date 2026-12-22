import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { PriceImport } from "@/features/explore/price-import";

export const metadata: Metadata = { title: "Impor harga" };

export default function PriceImportPage() {
  return <Suspense fallback={<PageSkeleton shape="rows" />}><PriceImport /></Suspense>;
}

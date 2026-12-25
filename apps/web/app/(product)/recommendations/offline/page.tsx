import type { Metadata } from "next";
import { OfflineRecommendation } from "@/features/offline/offline-recommendation";

export const metadata: Metadata = { title: "Detail rekomendasi" };

/** Without a connection the service worker answers with this page for the address of any recommendation. */
export default function OfflineRecommendationPage() {
  return <OfflineRecommendation />;
}

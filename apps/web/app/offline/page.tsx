import type { Metadata } from "next";
import { OfflinePage } from "@/features/offline/offline-page";

export const metadata: Metadata = { title: "Tidak ada koneksi", robots: { index: false } };

/** Shown by the service worker instead of a page that is not on the device. The address stays that of the page. */
export default function Page() {
  return <OfflinePage />;
}

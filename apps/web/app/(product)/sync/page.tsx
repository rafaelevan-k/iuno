import type { Metadata } from "next";
import { Sync } from "@/features/sync/sync";

export const metadata: Metadata = { title: "Sinkronisasi" };

export default function SyncPage() {
  return <Sync />;
}

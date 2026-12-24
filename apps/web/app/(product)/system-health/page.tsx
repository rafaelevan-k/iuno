import type { Metadata } from "next";
import { SystemHealth } from "@/features/system-health/system-health";

export const metadata: Metadata = { title: "Kesehatan sistem" };

export default function SystemHealthPage() {
  return <SystemHealth />;
}

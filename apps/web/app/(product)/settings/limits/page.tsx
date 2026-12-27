import type { Metadata } from "next";
import { LimitsPage } from "@/features/settings/limits-page";

export const metadata: Metadata = { title: "Batas investasi" };

export default function Page() {
  return <LimitsPage />;
}

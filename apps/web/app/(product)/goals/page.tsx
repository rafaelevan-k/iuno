import type { Metadata } from "next";
import Goals from "@/features/goals/goals";

export const metadata: Metadata = { title: "Tujuan" };

export default function GoalsPage() {
  return <Goals />;
}

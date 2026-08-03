import type { Metadata } from "next";
import Dashboard from "@/features/dashboard/dashboard";

export const metadata: Metadata = { title: "Ringkasan · Iuno" };

export default function DashboardPage() {
  return <Dashboard />;
}

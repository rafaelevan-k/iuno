import type { Metadata } from "next";
import { EarlyRequests } from "@/components/early-requests";
import Dashboard from "@/features/dashboard/dashboard";

export const metadata: Metadata = { title: "Ringkasan" };

export default function DashboardPage() {
  return <><EarlyRequests /><Dashboard /></>;
}

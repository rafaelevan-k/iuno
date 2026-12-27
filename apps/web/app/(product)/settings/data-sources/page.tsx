import type { Metadata } from "next";
import { DataSourcesPage } from "@/features/settings/data-sources-page";

export const metadata: Metadata = { title: "Sumber data" };

export default function Page() {
  return <DataSourcesPage />;
}

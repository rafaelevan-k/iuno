import type { Metadata } from "next";
import { PrivacyPage } from "@/features/settings/privacy-page";
import { readLegalDocuments } from "@/lib/legal-documents";

export const metadata: Metadata = { title: "Privasi dan data" };

export default async function Page() {
  return <PrivacyPage documents={await readLegalDocuments()} />;
}

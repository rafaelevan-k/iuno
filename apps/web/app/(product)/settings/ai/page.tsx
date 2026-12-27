import type { Metadata } from "next";
import { AiSettingsPage } from "@/features/settings/ai-page";
import { readLegalDocuments } from "@/lib/legal-documents";

export const metadata: Metadata = { title: "AI" };

export default async function Page() {
  const { privacy_notice } = await readLegalDocuments();
  return <AiSettingsPage privacyNotice={privacy_notice} />;
}

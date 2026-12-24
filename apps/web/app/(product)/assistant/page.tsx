import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/states/page-skeleton";
import Assistant from "@/features/assistant/assistant";
import { readLegalDocuments } from "@/lib/legal-documents";

export const metadata: Metadata = { title: "Iuno Assistant" };

export default async function AssistantPage() {
  const { privacy_notice } = await readLegalDocuments();
  // Reading the conversation from the address needs the browser; until then the page is a skeleton.
  return <Suspense fallback={<PageSkeleton shape="chat" />}><Assistant privacyNotice={privacy_notice} /></Suspense>;
}

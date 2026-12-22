import type { Metadata } from "next";
import { Onboarding } from "@/features/onboarding/onboarding";
import { readLegalDocuments } from "@/lib/legal-documents";

export const metadata: Metadata = { title: "Onboarding", robots: { index: false } };

export default async function OnboardingPage() {
  return <Onboarding documents={await readLegalDocuments()} />;
}

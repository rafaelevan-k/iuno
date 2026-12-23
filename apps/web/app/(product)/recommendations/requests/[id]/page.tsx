import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import RequestStatus from "@/features/recommendations/request-status";

export const metadata: Metadata = { title: "Permintaan rekomendasi" };

export default async function RecommendationRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <RequestStatus key={id} id={id} />;
}

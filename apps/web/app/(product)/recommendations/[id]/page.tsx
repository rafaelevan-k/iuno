import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import RecommendationDetail from "@/features/recommendations/recommendation-detail";

export const metadata: Metadata = { title: "Detail rekomendasi" };

export default async function RecommendationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <RecommendationDetail key={id} id={id} />;
}

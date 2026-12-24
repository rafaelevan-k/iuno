import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import ReviewPage from "@/features/reviews/review-page";

export const metadata: Metadata = { title: "Tinjauan keputusan" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ReviewPage key={id} id={id} />;
}

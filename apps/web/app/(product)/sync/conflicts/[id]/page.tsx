import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ConflictPage } from "@/features/sync/conflict-page";

export const metadata: Metadata = { title: "Pilih versi" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ConflictPage key={id} id={id} />;
}

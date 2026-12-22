import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import InstrumentDetail from "@/features/explore/instrument-detail";

export const metadata: Metadata = { title: "Detail instrumen" };

export default async function InstrumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <InstrumentDetail key={id} id={id} />;
}

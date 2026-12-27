import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OpenNotification } from "@/features/notifications/open-notification";

export const metadata: Metadata = { title: "Notifikasi" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <OpenNotification key={id} id={id} />;
}

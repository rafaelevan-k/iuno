import type { Metadata } from "next";
import { Learn } from "@/features/learn/learn";

export const metadata: Metadata = { title: "Belajar istilah" };

export default function LearnPage() {
  return <Learn />;
}

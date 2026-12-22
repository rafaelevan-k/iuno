import type { Metadata } from "next";
import { Imports } from "@/features/imports/imports";

export const metadata: Metadata = { title: "Impor transaksi" };

export default function ImportPage() {
  return <Imports />;
}

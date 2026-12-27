import type { Metadata } from "next";
import { DeletionPlanned } from "@/features/login/deletion-planned";

export const metadata: Metadata = { title: "Penghapusan dijadwalkan", robots: { index: false } };

/** The last page of deleting an account. Nobody is signed in any more by then. */
export default function Page() {
  return <DeletionPlanned />;
}

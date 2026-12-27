import type { Metadata } from "next";
import { DeleteAccountPage } from "@/features/settings/delete-account-page";

export const metadata: Metadata = { title: "Hapus akun" };

export default function Page() {
  return <DeleteAccountPage />;
}

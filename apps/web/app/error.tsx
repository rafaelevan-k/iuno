"use client";

import { NightPage } from "@/components/night-page";
import { PageCrash } from "@/components/states/page-crash";

/** For the pages without a menu, and for when the menu itself fails. */
export default function AppError(props: { error: unknown; retry: () => void }) {
  return <NightPage><PageCrash {...props} advice="Coba lagi. Kalau tetap gagal, tutup lalu buka Iuno lagi." className="bg-transparent" /></NightPage>;
}

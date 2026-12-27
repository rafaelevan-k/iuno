"use client";

import Link from "next/link";
import { useEffect } from "react";
import { NightPage } from "@/components/night-page";
import { EmptyState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { HOME } from "@/lib/auth/redirect";
import { reloadPage } from "@/lib/reload";

export function OfflinePage() {
  useEffect(() => {
    window.addEventListener("online", reloadPage);
    return () => window.removeEventListener("online", reloadPage);
  }, []);

  return (
    <NightPage>
      <EmptyState
        as="h1"
        icon="offline"
        title="Halaman ini butuh koneksi"
        description="Ringkasan, Portofolio, Tujuan, rekomendasi terakhirmu, dan daftar istilah tetap bisa dibaca. Begitu tersambung lagi, halaman ini dimuat sendiri."
        action={<div className="flex flex-wrap justify-center gap-3"><Button onClick={reloadPage}>Coba lagi</Button><Button asChild variant="outline"><Link href={HOME}>Buka Ringkasan</Link></Button></div>}
      />
    </NightPage>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { NightPage } from "@/components/night-page";
import { EmptyState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Halaman tidak ditemukan" };

export default function NotFound() {
  return (
    <NightPage>
      <EmptyState
        as="h1"
        icon="compass"
        title="Halaman tidak ditemukan"
        description="Alamatnya mungkin salah ketik atau sudah dipindahkan."
        action={<div className="flex flex-wrap justify-center gap-3"><Button asChild><Link href="/dashboard">Buka Ringkasan</Link></Button><Button asChild variant="outline"><Link href="/">Halaman depan</Link></Button></div>}
      />
    </NightPage>
  );
}

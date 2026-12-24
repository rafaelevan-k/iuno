"use client";

import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { ImportFlow } from "./import-flow";
import { ImportHistory } from "./import-history";

export function Imports() {
  return (
    <div className="grid gap-8">
      <PageHeader back={{ href: "/portfolio", label: "Portofolio" }} title="Impor transaksi" about="Masukkan riwayat transaksimu sekaligus dari file CSV. Setiap baris diperiksa dulu, dan impor yang keliru bisa dibatalkan." />
      <section aria-labelledby="import-file" className="grid gap-5 rounded-xl bg-card shadow-lit p-5 sm:p-7">
        <h2 id="import-file" className="sr-only">File baru</h2>
        <ImportFlow afterImport={<Button asChild><Link href="/portfolio?tab=transactions">Lihat transaksi</Link></Button>} />
      </section>
      <ImportHistory />
    </div>
  );
}

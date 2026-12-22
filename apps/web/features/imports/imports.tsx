"use client";

import Link from "next/link";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ImportFlow } from "./import-flow";
import { ImportHistory } from "./import-history";

export function Imports() {
  return (
    <div className="grid gap-8">
      <header className="grid justify-items-start gap-3">
        <Link href="/portfolio" className="inline-flex min-h-touch items-center gap-2 text-sm text-iuno-blue-soft underline-offset-4 hover:underline"><Icon name="chevron" className="size-4 rotate-180" />Portofolio</Link>
        <h1 className="m-0 font-display text-[clamp(36px,4vw,50px)] leading-tight font-normal tracking-display">Impor transaksi</h1>
        <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Masukkan riwayat transaksimu sekaligus dari file CSV. Setiap baris diperiksa dulu, dan impor yang keliru bisa dibatalkan.</p>
      </header>
      <section aria-labelledby="import-file" className="grid gap-5 rounded-xl border border-border bg-panel p-4 xs:p-5 sm:p-6">
        <h2 id="import-file" className="m-0 font-display text-2xl font-normal tracking-title">File baru</h2>
        <ImportFlow afterImport={<Button asChild><Link href="/portfolio?tab=transactions">Lihat transaksi</Link></Button>} />
      </section>
      <ImportHistory />
    </div>
  );
}

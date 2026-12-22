"use client";

import { ErrorState } from "@/components/states/page-states";

/** The message can name internals, so it stays in the console. */
export default function ProductError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorState as="h1" title="Halaman ini gagal ditampilkan" description="Data yang sudah tersimpan tidak berubah. Coba lagi, atau pindah ke halaman lain lewat menu." onRetry={retry} />;
}

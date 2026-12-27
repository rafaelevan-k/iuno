"use client";

import { PageCrash } from "@/components/states/page-crash";

export default function ProductError(props: { error: unknown; retry: () => void }) {
  return <PageCrash {...props} advice="Coba lagi, atau pindah ke halaman lain lewat menu." />;
}

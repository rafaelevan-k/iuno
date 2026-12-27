"use client";

import { useEffect } from "react";
import { countCrash } from "@/lib/product-events";
import { reportError } from "@/lib/telemetry";
import { ErrorState } from "./page-states";

/** Instead of a page that could not be shown. The message can name internals, so it stays in the console. */
export function PageCrash({ error, retry, advice, className }: { error: unknown; retry: () => void; advice: string; className?: string }) {
  useEffect(() => {
    reportError(error);
    countCrash();
  }, [error]);
  return <ErrorState as="h1" title="Halaman ini gagal ditampilkan" description={`Data yang sudah tersimpan tidak berubah. ${advice}`} onRetry={retry} className={className} />;
}

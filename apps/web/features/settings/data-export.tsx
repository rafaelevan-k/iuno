import type { DataExport as Export } from "@iuno/contracts";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { dataExportAddress } from "@/lib/api/privacy";
import { needsSignIn } from "@/lib/auth/errors";
import { download } from "@/lib/download";
import { useDataExport, useRequestDataExport } from "@/lib/queries/privacy";
import { SignInAgain } from "./sign-in-again";

const MEGABYTE = 1_000_000;
const inUnit = (value: number, unit: "megabyte" | "kilobyte") => new Intl.NumberFormat("id-ID", { style: "unit", unit, maximumFractionDigits: unit === "megabyte" ? 1 : 0 }).format(value);
const describeSize = (bytes: number) => bytes >= MEGABYTE ? inUnit(bytes / MEGABYTE, "megabyte") : inUnit(Math.max(1, bytes / 1_000), "kilobyte");

/** Without a key for the journal the API cannot make one, and says so. */
const describeRequest = (error: unknown) => error instanceof IunoApiError && error.code === "SERVICE_UNAVAILABLE" && error.problem ? "Ekspor belum disiapkan di server ini. Isi JOURNAL_ENCRYPTION_KEYS di berkas .env, lalu nyalakan ulang API-nya." : describeApiError(error);

/** Asks for a file with everything, waits for it, and hands it over. `next` is the page to come back to after signing in again. */
export function DataExport({ next }: { next: string }) {
  const { data, error, isFetching, refetch } = useDataExport();
  const request = useRequestDataExport();

  if (data === undefined) {
    return error === null
      ? <Skeleton className="h-32 rounded-xl" />
      : <div role="alert" className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">Keadaan ekspor belum bisa dimuat. {describeApiError(error)}</p><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button></div>;
  }

  /** It can have expired while this page was open, and then the browser would save an error. */
  async function fetchFile() {
    const { data: latest } = await refetch();
    if (latest?.status === "ready") download(dataExportAddress(latest.id));
  }
  const isBusy = request.isPending || data?.status === "queued";
  const makes = (label: string, variant: "secondary" | "ghost" = "secondary") => <OnlineButton variant={variant} aria-disabled={isBusy} onClick={() => { if (!isBusy) request.mutate(); }}>{isBusy ? "Menyiapkan…" : label}</OnlineButton>;

  return (
    <div className="grid justify-items-start gap-5 rounded-xl bg-card p-5 text-sm leading-relaxed shadow-lit sm:p-7">
      <div role="status" className="grid gap-1.5"><State file={data} /></div>
      {request.error !== null && (needsSignIn(request.error)
        ? <SignInAgain next={next}>File ini berisi semua datamu, jadi Iuno perlu memastikan ini benar kamu. Masuk lagi, lalu buat ekspornya dalam 10 menit.</SignInAgain>
        : <p role="alert" className="m-0 text-negative">{describeRequest(request.error)}</p>)}
      <div className="flex flex-wrap gap-2">
        {data?.status === "ready"
          ? <><OnlineButton variant="secondary" aria-disabled={isFetching} onClick={() => void fetchFile()}>Unduh ZIP</OnlineButton>{makes("Buat yang baru", "ghost")}</>
          : makes(data === null ? "Buat ekspor" : "Buat lagi")}
      </div>
    </div>
  );
}

function State({ file }: { file: Export | null }) {
  switch (file?.status) {
    case undefined: return <p className="m-0">Semua datamu dalam satu ZIP: satu file JSON, satu CSV per jenis data, dan transaksi yang bisa diimpor lagi.</p>;
    case "queued": return (
      <>
        <p className="m-0 font-strong">Ekspormu sedang disiapkan</p>
        <p className="m-0 text-muted-foreground">Biasanya kurang dari satu menit. Kamu boleh membuka halaman lain, lalu kembali ke sini.</p>
        <div aria-hidden="true" className="mt-2 h-2 w-64 max-w-full overflow-hidden rounded-pill bg-crater"><div className="h-full w-1/3 rounded-pill bg-iuno-blue-soft motion-safe:animate-pulse" /></div>
      </>
    );
    case "ready": return (
      <>
        <p className="m-0 font-strong">Ekspormu siap{file!.sizeBytes !== null && `, ${describeSize(file!.sizeBytes)}`}</p>
        <p className="m-0 text-muted-foreground">Bisa diunduh sampai <DateTime value={file!.expiresAt} />, hanya di perangkat ini dan sebelum kamu keluar. Filenya tidak terkunci, jadi simpan di tempat yang aman.</p>
      </>
    );
    case "failed": return <><p className="m-0 font-strong">Ekspor gagal dibuat</p><p className="m-0 text-muted-foreground">Datamu tidak berubah. Coba buat lagi; kalau tetap gagal, periksa log server.</p></>;
    case "expired": return <><p className="m-0 font-strong">File ekspornya sudah dihapus</p><p className="m-0 text-muted-foreground">Setiap file hanya disimpan 24 jam. Buat lagi kalau masih kamu butuhkan.</p></>;
  }
}

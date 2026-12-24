"use client";

import { describeService } from "@/components/app-shell/service-status";
import { IconDisc } from "@/components/data/icon-disc";
import { DateTime } from "@/components/data/values";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { useServiceStatus } from "@/lib/queries/service";
import { useHydrated } from "@/lib/use-hydrated";

const STATES = {
  up: { icon: "check", tone: "positive", about: "API dan databasenya menjawab. Data yang kamu lihat dan simpan berjalan seperti biasa." },
  down: { icon: "alert", tone: "negative", about: "Data belum bisa dimuat atau disimpan. Yang sudah tersimpan tetap aman, dan isian di formulir yang terbuka tidak hilang." },
  checking: { icon: "clock", tone: "neutral", about: "Status ini dicek ulang setiap menit selama halaman terbuka." },
} as const;

/** Whether Iuno works now. It only says what was checked. */
export function SystemHealth() {
  // The frame of the app may know the status before this page is shown.
  const isHydrated = useHydrated();
  const status = useServiceStatus();
  const { state, text } = describeService({ ...status, isPending: status.isPending || !isHydrated } as typeof status);
  const { icon, tone, about } = STATES[state];
  const checkedAt = Math.max(status.dataUpdatedAt, status.errorUpdatedAt);
  return (
    <div className="grid gap-12">
      <PageHeader title="Kesehatan sistem" about="Apakah Iuno sedang berjalan dengan baik." />
      <section aria-labelledby="service" className="flex flex-wrap items-start gap-x-6 gap-y-5 rounded-xl bg-card p-5 shadow-lit sm:p-7">
        <IconDisc icon={icon} tone={tone} className="size-14 [&_svg]:size-6" />
        <div className="grid min-w-0 flex-[1_1_300px] gap-2">
          <div role="status"><h2 id="service" className="m-0 text-[clamp(1.5rem,1.3rem+0.9vw,2rem)] leading-tight font-semibold tracking-hero">{text}</h2></div>
          <p className="m-0 max-w-[58ch] leading-relaxed text-muted-foreground">{about}</p>
          {isHydrated && checkedAt > 0 && <p className="m-0 text-sm text-muted-foreground">Dicek <DateTime value={new Date(checkedAt).toISOString()} /></p>}
        </div>
        <Button variant="secondary" disabled={isHydrated && status.isFetching} onClick={() => void status.refetch()}>{isHydrated && status.isFetching ? "Mengecek…" : "Cek sekarang"}</Button>
      </section>
      <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">Umur data dari setiap sumber harga dan pekerjaan yang berjalan di latar belakang belum tampil di sini. Tanggal tiap harga tetap tertulis di sebelah harganya.</p>
    </div>
  );
}

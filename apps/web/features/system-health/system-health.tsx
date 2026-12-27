"use client";

import { useState } from "react";
import { describeService } from "@/components/app-shell/service-status";
import { IconDisc } from "@/components/data/icon-disc";
import { DateTime } from "@/components/data/values";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { usePending } from "@/lib/offline/pending";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useDataHealth, useSystemHealth } from "@/lib/queries/health";
import { useServiceStatus } from "@/lib/queries/service";
import { useHydrated } from "@/lib/use-hydrated";
import { NotChecked, type Verdict } from "./health-section";
import { JobHealth } from "./job-health";
import { PriceHealth } from "./price-health";
import { findProblems, ProblemList, type Area, type Problem } from "./problems";
import { AiHealth, SyncHealth } from "./sync-and-ai-health";

type Overall = { icon: "check" | "alert" | "clock"; tone: "positive" | "negative" | "warning" | "neutral"; title: string; about: string };

const DOWN = "Data belum bisa dimuat atau disimpan. Yang sudah tersimpan tetap aman, dan isian di formulir yang terbuka tidak hilang.";

function judge(service: ReturnType<typeof describeService>, checks: readonly { data: unknown; error: Error | null }[], problems: readonly Problem[]): Overall {
  if (service.state === "down") return { icon: "alert", tone: "negative", title: service.text, about: DOWN };
  if (service.state === "checking" || checks.some(({ data, error }) => data === undefined && error === null)) return { icon: "clock", tone: "neutral", title: service.state === "checking" ? service.text : "Memeriksa keadaan…", about: "Keadaannya dicek ulang setiap menit selama halaman ini terbuka." };
  const broken = problems.filter(({ isMissing }) => !isMissing).length;
  // What is not known must not look like it works.
  if (checks.some(({ error }) => error !== null)) return { icon: "alert", tone: "warning", title: "Sebagian belum bisa dicek", about: `Iuno menjawab, tetapi pemeriksaan keadaannya sendiri gagal. Itu belum berarti ada yang rusak.${broken > 0 ? ` Dari yang bisa dicek, ${broken} hal perlu dilihat.` : ""}` };
  if (broken > 0) return { icon: "alert", tone: "warning", title: `${broken} hal perlu dilihat`, about: "Iuno tetap bisa dipakai. Dampaknya dan yang bisa kamu lakukan tertulis di bawah." };
  return { icon: "check", tone: "positive", title: "Semua berjalan baik", about: `Tidak ada yang perlu kamu lakukan sekarang.${problems.length > 0 ? " Ada fitur yang belum disiapkan di server ini, dan yang lain tidak terpengaruh." : ""}` };
}

/** Whether the data and the services can be trusted now, and what to do when they cannot. */
export function SystemHealth() {
  // The frame of the app may know the status before this page is shown.
  const isHydrated = useHydrated();
  const status = useServiceStatus();
  const service = describeService({ ...status, isPending: status.isPending || !isHydrated } as typeof status);
  const [data, system] = [useDataHealth(), useSystemHealth()];
  const pending = usePending();

  const isDown = service.state === "down";
  // What was true before the connection was lost can have changed.
  const problems = findProblems({ data: isDown ? undefined : data.data, system: isDown ? undefined : system.data, pending });
  const { icon, tone, title, about } = judge(service, [data, system], problems);
  const checkedAt = Math.max(status.dataUpdatedAt, status.errorUpdatedAt);
  // Only when asked for: the page also checks by itself, every few seconds while something runs.
  const [isChecking, setIsChecking] = useState(false);
  async function check() {
    if (isChecking) return;
    setIsChecking(true);
    await Promise.all((isDown ? [status] : [status, data, system]).map(({ refetch }) => refetch()));
    setIsChecking(false);
  }

  const verdictOf = (area: Area): Verdict => {
    const found = problems.filter((problem) => problem.area === area);
    return found.length === 0 ? "good" : found.every(({ isMissing }) => isMissing) ? "missing" : "problem";
  };
  const knownAt = ({ data: known, error }: { data: { checkedAt: string } | undefined; error: Error | null }) => isDown || error !== null ? known?.checkedAt : undefined;
  const isOff = system.data?.ai.obstacle === "turned_off" || system.data?.ai.obstacle === "no_consent";
  const isLoading = useIsLoading(data, system) && !isDown;
  const isAsked = (query: { data: unknown; error: Error | null }) => query.data === undefined && query.error === null && !isDown;

  return (
    <div className="grid max-w-[860px] gap-12">
      <PageHeader title="Kesehatan sistem" about="Apakah data dan layanan Iuno bisa dipercaya sekarang." />
      <section aria-labelledby="service" className="flex flex-wrap items-start gap-x-6 gap-y-5 rounded-xl bg-card p-5 shadow-lit sm:p-7">
        <IconDisc icon={icon} tone={tone} className="size-14 [&_svg]:size-6" />
        <div className="grid min-w-0 flex-[1_1_300px] gap-2">
          <div role="status"><h2 id="service" className="m-0 text-[clamp(1.5rem,1.3rem+0.9vw,2rem)] leading-tight font-semibold tracking-hero">{title}</h2></div>
          <p className="m-0 max-w-[58ch] leading-relaxed text-muted-foreground">{about}</p>
          <p className="m-0 text-sm text-muted-foreground">{isHydrated && checkedAt > 0 ? <>Dicek <DateTime value={new Date(checkedAt).toISOString()} /></> : <SkeletonText like="Dicek 31 Des 2030, 00.00 WIB" />}</p>
        </div>
        <Button variant="secondary" aria-disabled={isChecking} onClick={() => void check()}>{isChecking ? "Mengecek…" : "Cek sekarang"}</Button>
      </section>
      {/* What needs a look goes on top, so nothing below it is shown before that is known. */}
      {isLoading ? <><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></> : <>
        <ProblemList title="Yang perlu dilihat" problems={problems.filter(({ isMissing }) => !isMissing)} />
        {isAsked(data) ? <Skeleton className="h-48 rounded-xl" /> : data.data
          ? <PriceHealth health={data.data} verdict={verdictOf("prices")} knownAt={knownAt(data)} />
          : !isDown && <NotChecked title="Harga dan data" about="Tanggal tiap harga tetap tertulis di sebelah harganya." query={data} />}
        {isAsked(system) ? <Skeleton className="h-48 rounded-xl" /> : system.data
          ? <JobHealth health={system.data} verdict={verdictOf("jobs")} knownAt={knownAt(system)} />
          : !isDown && <NotChecked title="Pekerjaan latar belakang dan AI" about="Halaman lain tetap bisa dipakai." query={system} />}
        <SyncHealth health={system.data?.sync} pending={pending} verdict={verdictOf("sync") === "good" && system.data === undefined ? "unknown" : verdictOf("sync")} knownAt={knownAt(system)} />
        {system.data && <AiHealth health={system.data.ai} verdict={isOff ? "off" : verdictOf("ai")} knownAt={knownAt(system)} />}
        <ProblemList title="Belum disiapkan di server" about="Fitur ini menunggu pengaturan dari pengelola server. Yang lain tidak terpengaruh." problems={problems.filter(({ isMissing }) => isMissing)} />
      </>}
    </div>
  );
}

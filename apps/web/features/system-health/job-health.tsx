import type { FailedJob, SystemHealth } from "@iuno/contracts";
import Link from "next/link";
import { useId, useState } from "react";
import { Figure } from "@/components/data/figure";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api/errors";
import { isWorking, useRetryJob } from "@/lib/queries/health";
import { Figures, HealthSection, type Verdict } from "./health-section";
import { wordsForJob } from "./job-words";
import { canRetry, FAILED_JOBS, LINK } from "./problems";

const SHOWN = 5;

/** Work in the background, and what of it failed. */
export function JobHealth({ health, verdict, knownAt }: { health: SystemHealth; verdict: Verdict; knownAt?: string | undefined }) {
  const { lastScheduledAt, waiting, running, retrying, failedCount, failed } = health.jobs;
  const retry = useRetryJob();
  const heading = useId();
  const [tried, setTried] = useState<{ id: string; name: string } | null>(null);
  const [showsAll, setShowsAll] = useState(false);
  const open = failed.filter(canRetry);
  const others = failed.filter((job) => !canRetry(job));

  const start = ({ id, type }: FailedJob) => retry.mutate(id, {
    onSuccess: () => {
      setTried({ id, name: wordsForJob(type).name });
      // The button is gone, and with it the focus.
      document.getElementById(heading)?.focus();
    },
  });

  return (
    <HealthSection id={heading} title="Pekerjaan latar belakang" verdict={verdict} knownAt={knownAt}>
      <Figures>
        <Figure term="Terakhir dimulai" className="text-sm"><DateTime value={lastScheduledAt} /></Figure>
        <Figure term="Sedang berjalan">{running}</Figure>
        <Figure term="Menunggu giliran">{waiting - retrying}</Figure>
        <Figure term="Dicoba lagi nanti">{retrying}</Figure>
      </Figures>
      <p role="status" className="m-0 empty:hidden">{tried !== null && (failed.some(({ id }) => id === tried.id) ? `${tried.name} gagal lagi.` : isWorking(health) ? `${tried.name} sedang dicoba lagi…` : `${tried.name} berhasil.`)}</p>
      {open.length > 0 && <div className="grid gap-3">
        <h3 id={FAILED_JOBS} tabIndex={-1} className="m-0 scroll-my-32 text-base font-strong outline-none">Gagal dan bisa dicoba lagi</h3>
        <ul className="m-0 grid list-none rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
          {(showsAll ? open : open.slice(0, SHOWN)).map((job) => {
            const isMine = retry.variables === job.id;
            return (
              <FailedJobRow key={job.id} job={job} error={isMine ? retry.error : null}>
                <OnlineButton variant="secondary" aria-label={`${isMine && retry.isPending ? "Memulai…" : "Coba lagi"}: ${wordsForJob(job.type).name}`} aria-disabled={job.retry !== "available" || retry.isPending} onClick={() => { if (job.retry === "available" && !retry.isPending) start(job); }}>{isMine && retry.isPending ? "Memulai…" : "Coba lagi"}</OnlineButton>
              </FailedJobRow>
            );
          })}
        </ul>
        {!showsAll && open.length > SHOWN && <Button variant="ghost" className="justify-self-start" onClick={() => setShowsAll(true)}>Tampilkan {open.length - SHOWN} lainnya</Button>}
      </div>}
      {others.length > 0 && <details className="group min-w-0">
        <summary className="flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline-offset-4 hover:underline">{others.length} kegagalan yang tidak perlu dicoba lagi di sini</summary>
        <ul className="m-0 grid list-none">{others.map((job) => <FailedJobRow key={job.id} job={job} />)}</ul>
      </details>}
      {failedCount > failed.length && <p className="m-0 text-muted-foreground">Yang tampil {failed.length} kegagalan terbaru dari {failedCount} dalam 90 hari.</p>}
    </HealthSection>
  );
}

async function copyTrace(traceId: string) {
  try {
    await navigator.clipboard.writeText(traceId);
    toast.success("Trace ID tersalin", "Cari ID ini di log server atau catatan audit.");
  } catch {
    toast.error("Trace ID belum tersalin", "Pilih ID-nya di halaman ini, lalu salin sendiri.");
  }
}

function FailedJobRow({ job: { type, errorCode, traceId, attempts, failedAt, recoveredAt, retry, retryAvailableAt }, error = null, children }: { job: FailedJob; error?: Error | null; children?: React.ReactNode }) {
  const { name, impact, startedAt } = wordsForJob(type);
  return (
    <li className="grid gap-3 border-t border-border py-5 first:border-t-0">
      <div className="grid gap-1">
        <h4 className="m-0 text-sm font-strong wrap-anywhere">{name}</h4>
        <p className="m-0 max-w-[62ch]">{recoveredAt === null ? impact : <>Sudah berhasil lagi pada <DateTime value={recoveredAt} />, jadi tidak ada yang tertinggal.</>}</p>
        {recoveredAt === null && retry === "ask_again" && startedAt && <p className="m-0">Mulai lagi dari halamannya. <Link href={startedAt.href} className={LINK}>{startedAt.label}</Link></p>}
        {recoveredAt === null && retry === "pointless" && <p className="m-0 max-w-[62ch]">Mencoba lagi akan gagal dengan cara yang sama. Sebabnya bisa dicari di log server dengan trace ID-nya.</p>}
        <p className="m-0 text-muted-foreground">Gagal <DateTime value={failedAt} /> setelah {attempts} kali dicoba. Kode {errorCode}.{retry === "too_soon" && <> Bisa dicoba lagi setelah <DateTime value={retryAvailableAt} />.</>}</p>
        <p className="m-0 font-mono text-xs text-muted-foreground wrap-anywhere">{traceId}</p>
      </div>
      {error !== null && <p role="alert" className="m-0 text-negative">{describeApiError(error)}</p>}
      <div className="flex flex-wrap gap-2">
        {children}
        <Button variant="ghost" aria-label={`Salin trace ID: ${name}`} onClick={() => void copyTrace(traceId)}>Salin trace ID</Button>
      </div>
    </li>
  );
}

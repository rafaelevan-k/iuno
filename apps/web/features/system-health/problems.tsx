import type { DataHealth, DegradedMode, SystemHealth } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { DateTime, Money } from "@/components/data/values";
import { SYNC_PAGE } from "@/features/sync/sync-address";
import { AI_SERVER_PROBLEMS } from "@/lib/ai-reasons";
import type { Pending } from "@/lib/offline/pending";
import { AI_SETTINGS_PAGE, DATA_SOURCES_PAGE } from "@/lib/settings-address";
import { reasonForAiFailure, wordsForJob } from "./job-words";

export const LINK = "text-iuno-blue-soft underline-offset-4 hover:underline";
export const FAILED_JOBS = "failed-jobs";

export type Area = "prices" | "jobs" | "sync" | "ai";
export type Problem = {
  key: string;
  /** The part of the page with the details. */
  area?: Area;
  /** Never worked on this server, because whoever runs it did not set it up. */
  isMissing?: boolean;
  title: string;
  impact: React.ReactNode;
  /** What the user can do, or what happens by itself. */
  help: React.ReactNode;
};

/** What the user can still press "Coba lagi" for. The rest was started anew, made up for, or cannot work. */
export const canRetry = ({ retry, recoveredAt }: SystemHealth["jobs"]["failed"][number]) => recoveredAt === null && (retry === "available" || retry === "too_soon");

const WITHOUT_AI = "Rekomendasi tetap dihitung, tetapi dijelaskan dengan kalimat baku Iuno. Assistant belum bisa menjawab.";
const ACCOUNT_FAILURES = new Set(["quota_exhausted", "not_authorized"]);

function describeMode(mode: DegradedMode, { ai }: SystemHealth, data: DataHealth | undefined): Omit<Problem, "key"> {
  switch (mode) {
    case "background_work_stopped": return {
      area: "jobs", title: "Pekerjaan latar belakang berhenti",
      impact: "Harga tidak diperbarui otomatis, pengingat bisa terlambat, dan rekomendasi atau jawaban Assistant yang baru bisa tertahan. Yang kamu catat sendiri tetap tersimpan.",
      help: "Pastikan proses API menyala. Kalau pekerjaannya dijalankan lewat QStash, periksa jadwalnya di konsol Upstash.",
    };
    case "price_source_down": {
      const until = data?.providers.flatMap(({ status, pausedUntil }) => status === "paused" && pausedUntil !== null ? [pausedUntil] : []).sort()[0];
      return {
        area: "prices", title: "Sumber harga sedang bermasalah",
        impact: "Harga terakhir tetap dipakai dengan tanggalnya. Begitu harga itu usang, rekomendasi melewatinya.",
        help: <>{until === undefined ? "Iuno bertanya lagi sendiri." : <>Iuno bertanya lagi sendiri setelah <DateTime value={until} />.</>} Kalau butuh sekarang, <Link href={DATA_SOURCES_PAGE} className={LINK}>catat harganya sendiri</Link>.</>,
      };
    }
    case "ai_unavailable": return ai.obstacle === "budget_used_up"
      ? { area: "ai", title: "Budget AI bulan ini habis", impact: WITHOUT_AI, help: <>Sisanya <Money value={ai.budget.remaining} fractionDigits={0} />, kurang untuk satu permintaan. Budget dihitung ulang mulai tanggal 1 bulan depan, atau <Link href={AI_SETTINGS_PAGE} className={LINK}>naikkan sekarang</Link>.</> }
      : { area: "ai", isMissing: true, title: "AI", impact: WITHOUT_AI, help: ai.obstacle === null || ai.obstacle === "no_consent" || ai.obstacle === "turned_off" ? "Periksa pengaturan AI." : AI_SERVER_PROBLEMS[ai.obstacle] };
    case "ai_provider_failing": {
      const latest = ai.failures[0]?.code;
      return {
        area: "ai", title: `${ai.model.provider.name} sedang tidak menjawab`, impact: WITHOUT_AI,
        help: <>{latest !== undefined && <>Permintaan terakhir gagal karena {reasonForAiFailure(latest)}. </>}{latest !== undefined && ACCOUNT_FAILURES.has(latest) ? "Periksa akun dan API key-nya di situs penyedia." : <>Iuno mencobanya lagi setiap kali AI dibutuhkan. Kamu juga bisa <Link href={AI_SETTINGS_PAGE} className={LINK}>memilih model cadangan</Link>.</>}</>,
      };
    }
    case "journal_unavailable": return {
      isMissing: true, title: "Jurnal, Assistant, dan ekspor data",
      impact: "Ketiganya menyimpan teks pribadi, jadi belum bisa dibuka tanpa kunci enkripsi. Kalau sebelumnya pernah aktif, isinya masih tersimpan.",
      help: "Isi JOURNAL_ENCRYPTION_KEYS di berkas .env, lalu nyalakan ulang API-nya.",
    };
    case "push_unavailable": return {
      isMissing: true, title: "Notifikasi ke perangkat",
      impact: "Pemberitahuan hanya muncul di dalam Iuno.",
      help: "Jalankan pnpm push:create-key di server, lalu nyalakan ulang API-nya.",
    };
  }
}

/** Everything known that keeps Iuno from working fully, the widest first. */
export function findProblems({ data, system, pending }: { data: DataHealth | undefined; system: SystemHealth | undefined; pending: readonly Pending[] }): Problem[] {
  const problems: Problem[] = system === undefined ? [] : system.degraded.map((mode) => ({ key: mode, ...describeMode(mode, system, data) }));

  const failed = system?.jobs.failed.filter(canRetry) ?? [];
  if (failed.length > 0) {
    const kinds = [...new Set(failed.map(({ type }) => type))].map(wordsForJob);
    problems.push({
      key: "failed_jobs", area: "jobs", title: failed.length === 1 ? `${kinds[0]!.name} gagal` : `${failed.length} pekerjaan gagal`,
      impact: kinds.map(({ impact }) => impact).join(" "),
      help: <a href={`#${FAILED_JOBS}`} className={LINK}>Lihat dan coba lagi</a>,
    });
  }
  // The server knows those of every device.
  const conflicts = system?.sync.conflictCount ?? pending.filter(({ status }) => status === "conflict").length;
  if (conflicts > 0) {
    problems.push({
      key: "conflicts", area: "sync", title: `${conflicts} perubahan bentrok dengan data di server`,
      impact: "Versi di server yang dipakai sampai kamu memilih, jadi perubahanmu belum terhitung.",
      help: <Link href={SYNC_PAGE} className={LINK}>Pilih versinya</Link>,
    });
  }
  const refused = pending.filter(({ status }) => status === "failed").length;
  if (refused > 0) {
    problems.push({
      key: "refused", area: "sync", title: `${refused} perubahan di perangkat ini ditolak server`,
      impact: "Isinya aman di perangkat ini, tetapi belum tercatat dan belum terhitung di portofoliomu.",
      help: <Link href={SYNC_PAGE} className={LINK}>Perbaiki isinya</Link>,
    });
  }
  if (data !== undefined) {
    const { staleCount, missingCount, heldCount } = data.prices;
    const outdated = data.indicators.filter(({ status }) => status === "stale").length;
    if (staleCount + missingCount > 0) {
      problems.push({
        key: "outdated_prices", area: "prices", title: `${staleCount + missingCount} instrumen tidak punya harga terkini`,
        impact: "Nilainya di portofolio bisa berbeda dari sekarang, dan rekomendasi melewatinya.",
        help: <Link href={DATA_SOURCES_PAGE} className={LINK}>Lihat instrumennya</Link>,
      });
    }
    if (heldCount > 0) {
      problems.push({
        key: "held_prices", area: "prices", title: `${heldCount} harga otomatis perlu dicek`,
        impact: "Harganya meragukan, jadi belum dipakai.",
        help: <Link href={DATA_SOURCES_PAGE} className={LINK}>Lihat alasannya</Link>,
      });
    }
    if (outdated > 0) {
      problems.push({
        key: "outdated_indicators", area: "prices", title: `${outdated} indikator ekonomi perlu diperbarui`,
        impact: "Assistant bisa membandingkan dengan bunga atau inflasi yang sudah lama.",
        help: <Link href={DATA_SOURCES_PAGE} className={LINK}>Catat angka terbarunya</Link>,
      });
    }
  }
  return problems;
}

export function ProblemList({ title, about, problems }: { title: string; about?: string; problems: readonly Problem[] }) {
  const id = useId();
  if (problems.length === 0) return null;
  return (
    <section aria-labelledby={id} className="grid gap-5">
      <div className="grid gap-1.5">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        {about && <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">{about}</p>}
      </div>
      <ul className="m-0 grid list-none rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
        {problems.map(({ key, title: name, impact, help, isMissing }) => (
          <li key={key} className="flex items-start gap-4 border-t border-border py-5 first:border-t-0">
            <IconDisc icon={isMissing ? "info" : "alert"} tone={isMissing ? "neutral" : "warning"} />
            <div className="grid min-w-0 gap-1.5 text-sm leading-relaxed">
              <h3 className="m-0 text-base font-strong wrap-anywhere">{name}</h3>
              <p className="m-0 max-w-[62ch]">{impact}</p>
              <p className="m-0 max-w-[62ch] text-muted-foreground wrap-anywhere">{help}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

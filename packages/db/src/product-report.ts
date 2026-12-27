import { sql, type SQL } from "drizzle-orm";

import type { IunoDatabase } from "./client.js";

type Unit = "count" | "milliseconds" | "tokens" | "usd";
type Target = Readonly<{ atLeast: number } | { atMost: number }>;
export type ReportArea = "Corong" | "Mutu rekomendasi" | "Perilaku" | "Sistem" | "Privasi";
export type ReportLine = Readonly<{
  area: ReportArea;
  label: string;
  unit: Unit;
  /** Null when there was nothing to measure. */
  value: number | null;
  /** What the value is a part of. */
  of?: number;
  /** For the share of `of`, or for the value when there is no `of`. */
  target?: Target;
}>;

/** A query that gives one row with `value`, and `of` when the value is a part of something. */
type Measure = Readonly<{ area: ReportArea; label: string; unit?: Unit; target?: Target; query: (since: SQL) => SQL }>;

/** Only counts, durations, and what the models cost whoever runs Iuno: no amount, name, or text of a user can be in it. */
const MEASURES: readonly Measure[] = [
  { area: "Corong", label: "Pengguna yang menyelesaikan onboarding", query: () => sql`select count(progress.completed_at) as value, count(*) as of from users left join onboarding_progress as progress on progress.user_id = users.id` },
  { area: "Corong", label: "Pengguna yang sudah mencatat transaksi", query: () => sql`select count(*) filter (where exists (select from transactions where user_id = users.id)) as value, count(*) as of from users` },
  { area: "Corong", label: "Rekomendasi yang diminta", query: (since) => sql`select count(*) as value from recommendation_requests where requested_at >= ${since}` },
  { area: "Corong", label: "Permintaan yang menghasilkan rekomendasi", query: (since) => sql`select count(done.id) as value, count(*) as of from recommendation_requests as request left join recommendations as done on done.recommendation_request_id = request.id where requested_at >= ${since} and status <> 'cancelled'` },
  { area: "Corong", label: "Rekomendasi yang dibuka", query: (since) => sql`select count(opened.id) as value, count(*) as of from recommendations left join product_events as opened on opened.name = 'recommendation_opened' and opened.subject_id = recommendations.id and opened.user_id = recommendations.user_id where created_at >= ${since}` },
  { area: "Corong", label: "Rekomendasi yang diputuskan", query: (since) => sql`select count(*) filter (where exists (select from decision_logs where recommendation_id = recommendations.id)) as value, count(*) as of from recommendations where created_at >= ${since}` },
  { area: "Corong", label: "Tinjauan jatuh tempo yang diselesaikan", query: (since) => sql`select count(completed_at) as value, count(*) as of from outcome_reviews where due_on >= (${since})::date and due_on <= (now() at time zone 'Asia/Jakarta')::date` },

  { area: "Mutu rekomendasi", label: "Kandidat yang ditolak aturan kelayakan", query: (since) => sql`select count(*) filter (where not eligible) as value, count(*) as of from recommendation_candidates where evaluated_at >= ${since}` },
  { area: "Mutu rekomendasi", label: "Kandidat yang ditolak karena harganya usang", query: (since) => sql`select count(*) filter (where 'price_stale' = any(reason_codes)) as value, count(*) as of from recommendation_candidates where evaluated_at >= ${since}` },
  {
    area: "Mutu rekomendasi", label: "Rekomendasi yang bisa dijalankan dengan uangnya", target: { atLeast: 1 },
    // Worked out again from what was stored, so that it also finds a mistake of the calculation.
    query: (since) => sql`select count(*) filter (where coalesce(plan.is_feasible, true)) as value, count(*) as of from recommendations
      left join lateral (
        select bool_and(amount >= minimum_order) and sum(amount + fee_amount + price_buffer_amount) <= recommendations.investable_cash as is_feasible
        from recommendation_allocations where recommendation_id = recommendations.id
      ) as plan on true
      where created_at >= ${since}`,
  },
  { area: "Mutu rekomendasi", label: "Rekomendasi yang alasannya bisa ditelusuri ke fakta", target: { atLeast: 1 }, query: (since) => sql`select count(*) filter (where exists (select from recommendation_fact_links where recommendation_id = recommendations.id)) as value, count(*) as of from recommendations where created_at >= ${since}` },
  { area: "Mutu rekomendasi", label: "Lama sampai rekomendasi jadi (p75)", unit: "milliseconds", target: { atMost: 20_000 }, query: (since) => sql`select percentile_cont(0.75) within group (order by extract(epoch from completed_at - requested_at) * 1000) as value from recommendation_requests where status = 'completed' and requested_at >= ${since}` },

  {
    area: "Perilaku", label: "Keputusan yang mengikuti rencana",
    query: (since) => sql`select count(*) filter (where decision = 'accept' and (actual_amount is null or actual_amount <= coalesce(plan.total, 0))) as value, count(*) as of from decision_logs
      left join lateral (select sum(amount + fee_amount + price_buffer_amount) as total from recommendation_allocations where recommendation_id = decision_logs.recommendation_id) as plan on true
      where decision <> 'defer' and decided_at >= ${since}`,
  },
  { area: "Perilaku", label: "Jeda pertimbangan yang ditunggu sampai selesai", query: (since) => sql`select count(*) filter (where decision_logs.paused_until is null) as value, count(*) as of from decision_logs join recommendations on recommendations.id = decision_logs.recommendation_id where decision = 'accept' and explanation ->> 'pausedUntil' is not null and decided_at >= ${since}` },
  { area: "Perilaku", label: "Pola melewati anggaran yang ditemukan", query: (since) => sql`select count(*) as value from behavior_signals where signal_type = 'budget_drift' and detected_at >= ${since}` },
  { area: "Perilaku", label: "Pola yang dikoreksi atau disangkal", query: (since) => sql`select count(*) filter (where status in ('corrected', 'dismissed')) as value, count(*) as of from behavior_signals where detected_at >= ${since}` },

  { area: "Sistem", label: "Kunjungan tanpa galat", target: { atLeast: 0.995 }, query: (since) => sql`select count(*) filter (where not exists (select from product_events as crash where crash.name = 'app_crashed' and crash.subject_id = visit.subject_id and crash.user_id = visit.user_id)) as value, count(*) as of from product_events as visit where name = 'app_started' and occurred_at >= ${since}` },
  { area: "Sistem", label: "Lama sampai dasbor tampil (p75)", unit: "milliseconds", target: { atMost: 2_500 }, query: (since) => sql`select percentile_cont(0.75) within group (order by duration_ms) as value from product_events where name = 'dashboard_shown' and occurred_at >= ${since}` },
  { area: "Sistem", label: "Perubahan offline yang tersimpan", target: { atLeast: 0.99 }, query: (since) => sql`select count(*) filter (where status = 'completed') as value, count(*) as of from sync_operations where created_at >= ${since}` },
  { area: "Sistem", label: "Perubahan offline yang bentrok", query: (since) => sql`select count(*) filter (where status = 'conflict' or outcome in ('merged', 'server_kept', 'custom')) as value, count(*) as of from sync_operations where created_at >= ${since}` },
  { area: "Sistem", label: "Baris impor yang ditahan sebagai duplikat", query: (since) => sql`select coalesce(sum(duplicate_count), 0) as value, coalesce(sum(total_count), 0) as of from import_batches where created_at >= ${since}` },
  { area: "Sistem", label: "Pekerjaan yang perlu diulang", query: (since) => sql`select count(*) filter (where attempts > 1) as value, count(*) as of from jobs where created_at >= ${since} and attempts > 0` },
  { area: "Sistem", label: "Pekerjaan yang gagal terus", query: (since) => sql`select count(*) filter (where status = 'dead') as value, count(*) as of from jobs where created_at >= ${since} and attempts > 0` },
  { area: "Sistem", label: "Permintaan harga yang gagal", query: (since) => sql`select count(*) filter (where outcome = 'failed') as value, count(*) as of from data_fetches where received_at >= ${since}` },
  { area: "Sistem", label: "Permintaan AI yang gagal atau ditolak", query: (since) => sql`select count(*) filter (where outcome <> 'succeeded') as value, count(*) as of from ai_usage_events where outcome not in ('running', 'cancelled') and created_at >= ${since}` },
  { area: "Sistem", label: "Token AI", unit: "tokens", query: (since) => sql`select coalesce(sum(input_tokens + output_tokens), 0) as value from ai_usage_events where created_at >= ${since}` },
  { area: "Sistem", label: "Biaya AI yang diketahui", unit: "usd", query: (since) => sql`select coalesce(sum(cost_usd), 0) as value from ai_usage_events where created_at >= ${since}` },

  { area: "Privasi", label: "Pengguna yang menyetujui pemberitahuan privasi", query: () => sql`select count(*) filter (where latest.granted) as value, count(*) as of from users left join lateral (select granted from consents where user_id = users.id and type = 'privacy_notice' order by version desc limit 1) as latest on true` },
  { area: "Privasi", label: "Pengguna yang mengizinkan pemrosesan AI", query: () => sql`select count(*) filter (where exists (select from (select distinct on (provider) granted from consents where user_id = users.id and type = 'ai_processing' order by provider, version desc) as latest where granted)) as value, count(*) as of from users` },
  { area: "Privasi", label: "Ekspor data yang selesai", query: (since) => sql`select count(*) filter (where status = 'ready') as value, count(*) as of from data_exports where requested_at >= ${since}` },
  { area: "Privasi", label: "Penghapusan akun yang selesai", query: (since) => sql`select count(deleted_at) as value, count(*) as of from account_deletions where requested_at >= ${since}` },
  { area: "Privasi", label: "Pembersihan data lama yang berhasil", query: (since) => sql`select count(*) filter (where status = 'succeeded') as value, count(*) as of from jobs where type = 'delete_expired_records' and status in ('succeeded', 'dead') and created_at >= ${since}` },
];

/** What the last days say about whether Iuno helps, over all users together. */
export async function readProductReport(db: IunoDatabase, days: number): Promise<ReportLine[]> {
  const lines: ReportLine[] = [];
  for (const { area, label, unit = "count", target, query } of MEASURES) {
    // Both numbers come from a row that this query always gives, so it has the same shape with every driver.
    const [row] = await db.select({ value: sql<string | null>`measured.value::text`, of: sql<string | null>`to_jsonb(measured) ->> 'of'` })
      .from(sql`(${query(sql`(now() - make_interval(days => ${days}::integer))`)}) as measured`);
    const read = (text: string | null | undefined) => text === null || text === undefined ? null : Number(text);
    const whole = read(row?.of);
    lines.push({ area, label, unit, value: read(row?.value), ...(whole !== null && { of: whole }), ...(target && { target }) });
  }
  return lines;
}

const NUMBER = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const PERCENT = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 1 });

/** One line of text per measure. "Belum ada data" is not the same as nought. */
export function describeReportLine({ label, unit, value, of, target }: ReportLine): string {
  if (value === null || of === 0) return `${label}: belum ada data`;
  const measured = of === undefined ? value : value / of;
  const format = (amount: number) => of !== undefined ? PERCENT.format(amount)
    : unit === "milliseconds" ? `${NUMBER.format(amount / 1_000)} detik`
    : unit === "usd" ? `US$${NUMBER.format(amount)}`
    : NUMBER.format(amount);
  const shown = of === undefined ? format(value) : `${NUMBER.format(value)} dari ${NUMBER.format(of)} (${format(measured)})`;
  if (target === undefined) return `${label}: ${shown}`;
  const isMet = "atLeast" in target ? measured >= target.atLeast : measured <= target.atMost;
  const wanted = "atLeast" in target ? `minimal ${format(target.atLeast)}` : `maksimal ${format(target.atMost)}`;
  return `${label}: ${shown}, target ${wanted}: ${isMet ? "tercapai" : "belum tercapai"}`;
}

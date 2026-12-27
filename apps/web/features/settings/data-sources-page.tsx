"use client";

import { RecordIndicatorSchema, type DataSourceOverview, type Indicator, type IndicatorOverview } from "@iuno/contracts";
import Link from "next/link";
import { useId, useState } from "react";
import { DateTime, Percent } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { describeApiError, fieldErrorsOf } from "@/lib/api/errors";
import { formatDate, todayInJakarta } from "@/lib/format";
import { useDataSources, useIndicators, useRecordIndicator } from "@/lib/queries/data-sources";
import { SETTINGS_PAGE } from "@/lib/settings-address";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { Section } from "./section";

type Provider = DataSourceOverview["providers"][number];
type Current = IndicatorOverview["items"][number];

const LIST = "m-0 grid list-none gap-0 rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7";
const ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border py-4 first:border-t-0";
const LINK = "text-iuno-blue-soft underline-offset-4 hover:underline";
const PERCENT_FRACTION_DIGITS = 4;

const STATES: Record<Provider["status"], { label: string; variant: "neutral" | "positive" | "warning" }> = {
  not_asked_yet: { label: "Belum pernah ditanya", variant: "neutral" },
  working: { label: "Berjalan", variant: "positive" },
  failing: { label: "Bermasalah", variant: "warning" },
  paused: { label: "Dijeda", variant: "warning" },
};
const FAILURES: Record<NonNullable<Provider["lastFailure"]>, string> = {
  TIMEOUT: "terlalu lama menjawab",
  UNAVAILABLE: "sedang tidak bisa dihubungi",
  RATE_LIMITED: "kuotanya habis",
  UNAUTHORIZED: "API key-nya ditolak",
  BAD_RESPONSE: "jawabannya tidak dikenali",
};
/** Each of them finishes "Ditahan karena …". */
const HELD_REASONS: Record<DataSourceOverview["prices"]["held"][number]["reason"], string> = {
  UNREADABLE: "jawabannya tidak terbaca",
  OTHER_INSTRUMENT: "jawabannya tentang instrumen lain",
  OTHER_SOURCE: "tanggal itu sudah punya harga berbeda",
  UNUSUAL_CHANGE: "perubahannya tidak wajar",
  WEEKEND: "tanggalnya akhir pekan",
  UNKNOWN_INSTRUMENT: "sumbernya tidak mengenal instrumen ini",
};
const INDICATORS: Record<Indicator, { name: string; about: string }> = {
  bi_rate: { name: "BI-Rate", about: "Suku bunga acuan Bank Indonesia." },
  inflation_yoy: { name: "Inflasi tahunan", about: "Kenaikan harga dibanding bulan yang sama tahun lalu, dari BPS." },
  time_deposit_rate: { name: "Bunga deposito rata-rata", about: "Rata-rata bank umum, sebagai pembanding." },
  deposit_guarantee_rate: { name: "Bunga penjaminan LPS", about: "Deposito dengan bunga di atas ini tidak dijamin LPS." },
};

/** Where prices and figures about the economy come from, and what needs a look. */
export function DataSourcesPage() {
  const sources = useDataSources();
  const indicators = useIndicators();
  const failed = [sources, indicators].filter(({ error, data }) => error !== null && data === undefined);
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: SETTINGS_PAGE, label: "Pengaturan" }} title="Sumber data" about="Asal harga dan angka ekonomi yang dipakai Iuno. Yang tidak ada sumbernya tidak pernah dikira-kira." />
      <div className="grid max-w-[760px] gap-12">
        {failed[0]
          ? <ErrorState title="Sumber data belum dapat dimuat" description={describeApiError(failed[0].error)} retrying={failed.some(({ isFetching }) => isFetching)} onRetry={() => failed.forEach(({ refetch }) => void refetch())} />
          : sources.data === undefined || indicators.data === undefined
            ? <div role="status" aria-busy="true" className="grid gap-4"><span className="sr-only">Memuat sumber data…</span><Skeleton className="h-32 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>
            : <><Automatic providers={sources.data.providers} /><Prices prices={sources.data.prices} /><Indicators items={indicators.data.items} /></>}
      </div>
    </div>
  );
}

function Automatic({ providers }: { providers: readonly Provider[] }) {
  return (
    <Section title="Harga otomatis" about="Hanya harga saham BEI yang bisa diambil otomatis. Harga reksa dana dan obligasi kamu catat sendiri atau impor dari file.">
      {providers.length === 0
        ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum ada sumber yang aktif, jadi semua harga berasal dari catatanmu. Untuk mengaktifkannya, isi <code className="rounded-sm bg-crater px-1.5 py-0.5 text-foreground">EODHD_API_KEY</code> di berkas .env server, lalu nyalakan ulang API-nya.</p>
        : <ul className={LIST}>
          {providers.map(({ name, status, lastSuccessAt, lastFailureAt, lastFailure, pausedUntil }) => (
            <li key={name} className={ROW}>
              <div className="grid min-w-0 flex-[1_1_240px] gap-1 text-sm">
                <h3 className="m-0 text-sm font-strong wrap-anywhere">{name}</h3>
                <p className="m-0 leading-relaxed text-muted-foreground">{lastSuccessAt === null ? "Belum pernah berhasil." : <>Terakhir berhasil <DateTime value={lastSuccessAt} />.</>}{status !== "working" && lastFailure !== null && <> Terakhir gagal <DateTime value={lastFailureAt} />: {FAILURES[lastFailure]}.</>}{status === "paused" && pausedUntil !== null && <> Ditanya lagi setelah <DateTime value={pausedUntil} />.</>}</p>
              </div>
              <Badge variant={STATES[status].variant}>{STATES[status].label}</Badge>
            </li>
          ))}
        </ul>}
    </Section>
  );
}

function Prices({ prices: { trackedCount, outdated, held } }: Pick<DataSourceOverview, "prices">) {
  return (
    <Section title="Harga yang perlu dilihat" about={<>Rekomendasi tidak memakai harga yang usang. Buka instrumennya untuk mencatat harga, atau <Link href="/explore/import" className={LINK}>impor banyak harga sekaligus</Link>.</>}>
      {outdated.length === 0 && held.length === 0
        ? <p className="m-0 text-sm text-muted-foreground">{trackedCount === 0 ? "Belum ada instrumen di katalog." : `Harga ${trackedCount} instrumen masih baru.`}</p>
        : <ul className={LIST}>
          {held.map(({ instrumentId, name, provider, reason }) => (
            <li key={`held-${instrumentId}-${provider}`} className={ROW}>
              <div className="grid min-w-0 flex-[1_1_240px] gap-1 text-sm"><h3 className="m-0 text-sm font-strong wrap-anywhere"><Link href={`/explore/${instrumentId}`} className={LINK}>{name}</Link></h3><p className="m-0 leading-relaxed text-muted-foreground">Harga dari {provider} ditahan karena {HELD_REASONS[reason]}.</p></div>
              <Badge variant="warning">Ditahan</Badge>
            </li>
          ))}
          {outdated.map(({ instrumentId, name, status, latestDate }) => (
            <li key={instrumentId} className={ROW}>
              <div className="grid min-w-0 flex-[1_1_240px] gap-1 text-sm"><h3 className="m-0 text-sm font-strong wrap-anywhere"><Link href={`/explore/${instrumentId}`} className={LINK}>{name}</Link></h3><p className="m-0 leading-relaxed text-muted-foreground">{latestDate === null ? "Belum pernah ada harganya." : `Harga terakhir ${formatDate(latestDate)}.`}</p></div>
              <Badge variant={status === "stale" ? "warning" : "neutral"}>{status === "stale" ? "Usang" : "Belum ada"}</Badge>
            </li>
          ))}
        </ul>}
    </Section>
  );
}

function Indicators({ items }: { items: readonly Current[] }) {
  const [recording, setRecording] = useState<Current | null>(null);
  return (
    <Section title="Indikator ekonomi" about="Pembanding untuk rekomendasi dan Assistant. Belum ada jalur otomatisnya, jadi kamu mencatat angkanya dari situs resminya. Nilai lama tetap tersimpan.">
      <ul className={LIST}>
        {items.map((item) => {
          const { indicator, status, latest } = item;
          const { name, about } = INDICATORS[indicator];
          return (
            <li key={indicator} className={ROW}>
              <div className="grid min-w-0 flex-[1_1_240px] gap-1 text-sm">
                <div className="flex flex-wrap items-center gap-2"><h3 className="m-0 text-sm font-strong">{name}</h3>{status === "stale" && <Badge variant="warning">Perlu diperbarui</Badge>}</div>
                <p className="m-0 leading-relaxed text-muted-foreground">{about}</p>
                <p className="m-0 leading-relaxed">{latest === null ? "Belum ada nilainya." : <><Percent value={latest.value} fractionDigits={PERCENT_FRACTION_DIGITS} className="font-strong" /> per {formatDate(latest.date)}, dari {latest.source}</>}</p>
              </div>
              <OnlineButton variant="secondary" aria-label={`Catat nilai ${name}`} onClick={() => setRecording(item)}>Catat nilai</OnlineButton>
            </li>
          );
        })}
      </ul>
      <Dialog open={recording !== null} onOpenChange={(open) => { if (!open) setRecording(null); }}>
        {recording && <DialogContent><IndicatorForm current={recording} onSaved={() => setRecording(null)} /></DialogContent>}
      </Dialog>
    </Section>
  );
}

const FIELDS = ["value", "date", "source"] as const;
type Name = (typeof FIELDS)[number];
const MESSAGES: Record<Name, string> = { value: "Isi persennya, misalnya 4,75.", date: "Isi tanggalnya, paling baru hari ini.", source: "Tulis dari mana angkanya, misalnya situs Bank Indonesia." };

function IndicatorForm({ current: { indicator, latest }, onSaved }: { current: Current; onSaved: () => void }) {
  const id = useId();
  const record = useRecordIndicator();
  const keyFor = useIdempotencyKey();
  const [form, setForm] = useState({ value: "", date: todayInJakarta(), source: latest?.source ?? "" });
  const [errors, setErrors] = useState<Partial<Record<Name, string>>>({});
  const { name } = INDICATORS[indicator];
  const focus = (field: Name | undefined) => { if (field) document.getElementById(`${id}-${field}`)?.focus(); };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (record.isPending) return;
    const read = RecordIndicatorSchema.safeParse({ ...form, indicator, value: form.value.trim().replace(",", ".").replace(/^[−–]/, "-") });
    const wrong = FIELDS.filter((field) => read.error?.issues.some(({ path }) => path[0] === field) || (field === "date" && form.date > todayInJakarta()));
    setErrors(Object.fromEntries(wrong.map((field) => [field, MESSAGES[field]])));
    focus(wrong[0]);
    if (!read.success || wrong.length > 0) return;
    record.mutate({ input: read.data, idempotencyKey: keyFor(read.data) }, {
      onSuccess: () => { toast.success(`${name} tercatat`); onSaved(); },
      onError: (error) => {
        const rejected = fieldErrorsOf(error, FIELDS);
        setErrors(Object.fromEntries(rejected.map(({ name: field, message }) => [field, message])));
        focus(rejected[0]?.name);
      },
    });
  }
  const bind = (field: Name) => ({ value: form[field], readOnly: record.isPending, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [field]: event.target.value }) });

  return (
    <form noValidate className="grid gap-5" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Catat {name}</DialogTitle>
        <DialogDescription>Nilai untuk tanggal yang sudah ada menjadi koreksinya.</DialogDescription>
      </DialogHeader>
      <Field id={`${id}-value`} label="Nilai (persen per tahun)" error={errors.value}>{(control) => <Input {...control} {...bind("value")} inputMode="text" autoComplete="off" className="tabular-nums" />}</Field>
      <Field id={`${id}-date`} label="Berlaku per tanggal" hint="Hari mulai berlaku, atau hari terakhir periodenya." error={errors.date}>{(control) => <Input {...control} {...bind("date")} type="date" max={todayInJakarta()} />}</Field>
      <Field id={`${id}-source`} label="Sumber" error={errors.source}>{(control) => <Input {...control} {...bind("source")} autoComplete="off" />}</Field>
      {record.error !== null && <p role="alert" className="m-0 text-sm text-negative">{describeApiError(record.error)}</p>}
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <OnlineButton type="submit" aria-disabled={record.isPending}>{record.isPending ? "Menyimpan…" : "Simpan"}</OnlineButton>
      </DialogFooter>
    </form>
  );
}

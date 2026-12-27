"use client";

import type { Recommendation } from "@iuno/contracts";
import type { TermId } from "@iuno/domain/glossary";
import Link from "next/link";
import { useEffect, useId } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { Confidence } from "@/components/data/status";
import { DateTime } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { BackLink } from "@/components/page-header";
import { PageSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Term } from "@/components/term";
import { Button } from "@/components/ui/button";
import { describeHorizon, listNames } from "@/features/explore/labels";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { INSTRUMENT_CLASS_LABELS } from "@/lib/asset-classes";
import { behaviorTab } from "@/lib/behavior-address";
import { formatDate, formatDateTime, formatMoney, signOf, todayInJakarta } from "@/lib/format";
import { countOpenedRecommendation } from "@/lib/product-events";
import { useRecommendation } from "@/lib/queries/recommendations";
import { cn } from "@/lib/utils";
import { ACTIONS } from "./actions";
import { Candidates } from "./candidates";
import { Claims } from "./claims";
import { DecisionPanel } from "./decision-panel";
import { Evidence, namesIn } from "./evidence";
import { ExplanationNote } from "./explanation-note";
import { MoneyPlan } from "./money-plan";
import { HISTORY_PAGE, requestAddress } from "./request-address";

export default function RecommendationPage({ id }: { id: string }) {
  const { data, error, isFetching, refetch } = useRecommendation(id);
  if (data !== undefined) return <Detail recommendation={data} />;
  if (error === null) return <PageSkeleton shape="detail" />;
  if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") {
    return <RecommendationMissing />;
  }
  return <ErrorState as="h1" title="Rekomendasi belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />;
}

export function RecommendationMissing() {
  return <EmptyState as="h1" icon="search" title="Rekomendasi tidak ditemukan" description="Alamatnya mungkin keliru." action={<Button asChild variant="secondary"><Link href={HISTORY_PAGE}>Lihat riwayat rekomendasi</Link></Button>} />;
}

/** `raised` for the parts to act on. The others explain them. */
function Section({ title, explains, raised = false, children }: { title: string; explains?: TermId; raised?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("grid min-w-0 content-start gap-5", raised && "rounded-xl bg-card p-5 shadow-lit sm:p-7")}>
      <h2 id={id} className="m-0 text-section font-strong tracking-title">{explains ? <Term id={explains}>{title}</Term> : title}</h2>
      {children}
    </section>
  );
}

const Row = ({ term, explains, children }: { term: string; explains?: TermId; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-border py-2.5 first:border-t-0">
    <dt className="text-xs text-muted-foreground">{explains ? <Term id={explains}>{term}</Term> : term}</dt>
    <dd className="m-0 min-w-0 text-right text-sm wrap-anywhere">{children}</dd>
  </div>
);

/** Asks the same again, with today's prices and today's money. */
const again = ({ request: { goal, amount, assetClasses, constraints } }: Recommendation) =>
  requestAddress({ goalId: goal?.id, amount, assetClasses: assetClasses ?? [], instrumentIds: constraints.instrumentIds ?? [] });

/** Why this may no longer hold, or null while it does. */
function describeStaleness({ freshUntil, reviewOn }: Recommendation): string | null {
  if (freshUntil !== null && new Date(freshUntil) < new Date()) return `Harga yang dipakai sudah terlalu lama sejak ${formatDateTime(freshUntil)}. Harga, unit, dan pilihannya bisa berbeda sekarang.`;
  if (reviewOn < todayInJakarta()) return `Tanggal tinjau ulangnya, ${formatDate(reviewOn)}, sudah lewat. Kondisimu mungkin sudah berubah.`;
  return null;
}

function Detail({ recommendation }: { recommendation: Recommendation }) {
  const { action, summary, createdAt, request, reasons, risks, assumptions, alternatives, invalidationTriggers, confidence, behavior, facts, versions, disclaimer, pricesFrom, freshUntil, reviewOn } = recommendation;
  const { label, icon, tone, meaning } = ACTIONS[action];
  const names = namesIn(recommendation);
  const stale = describeStaleness(recommendation);
  const claims = { facts, names };
  useEffect(() => countOpenedRecommendation(recommendation.id), [recommendation.id]);
  return (
    <div className="grid gap-10">
      <header className="grid gap-4">
        <BackLink href={HISTORY_PAGE}>Riwayat rekomendasi</BackLink>
        <p className="m-0 flex items-center gap-3 text-lg font-strong"><IconDisc icon={icon} tone={tone} />{label}</p>
        <h1 className="m-0 max-w-[34ch] text-[clamp(1.625rem,1.3rem+1.4vw,2.375rem)] leading-[1.2] font-semibold tracking-hero text-pretty wrap-anywhere">{summary}</h1>
        <p className="m-0 max-w-[68ch] leading-relaxed text-muted-foreground">{meaning}</p>
        <p className="m-0 text-sm text-muted-foreground wrap-anywhere">Dibuat <DateTime value={createdAt} /> untuk {request.goal === null ? "semua tujuan aktifmu" : `tujuan ${request.goal.name}`}.</p>
        <ExplanationNote explanation={recommendation.explanation} />
      </header>

      {stale !== null && (
        <section aria-label="Hasil ini mungkin sudah usang" className="flex flex-col items-start gap-4 rounded-xl bg-warning/10 p-4 xs:p-5 md:flex-row md:items-center md:justify-between">
          <p className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" /><span><strong className="block font-strong">Hasil ini mungkin sudah usang</strong>{stale}</span></p>
          <Button asChild variant="secondary" className="md:shrink-0"><Link href={again(recommendation)}>Minta yang baru</Link></Button>
        </section>
      )}

      <div className="grid items-start gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-12">
          <Section raised title="Rencana uangmu">
            <MoneyPlan recommendation={recommendation} />
            <p className="m-0 flex items-start gap-3 border-t border-border pt-4 text-sm leading-relaxed text-muted-foreground"><Icon name="shield" className="mt-0.5 size-4 shrink-0 text-iuno-blue-soft" /><span>{disclaimer.text}</span></p>
          </Section>
          <Section title="Alasan"><Claims claims={reasons} {...claims} /></Section>
          {risks.length > 0 && <Section title="Risiko"><Claims claims={risks} {...claims} /></Section>}
          {behavior.length > 0 && (
            <Section title="Pola keputusanmu">
              <ul className="m-0 grid list-none gap-4 p-0">
                {behavior.map(({ signalId, text }) => <li key={signalId} className="border-l-2 border-iuno-blue-soft/35 pl-4 leading-relaxed wrap-anywhere">{text}</li>)}
              </ul>
              <p className="m-0 text-sm leading-relaxed text-muted-foreground">Dihitung Iuno dari transaksi, keputusan, dan jurnalmu, tanpa AI. Ini tentang keputusannya, bukan penilaian tentang dirimu. <Link href={behaviorTab("patterns")} className="text-iuno-blue-soft underline underline-offset-4">Lihat atau koreksi polanya</Link>.</p>
            </Section>
          )}
          <Section raised title="Keputusanmu"><DecisionPanel recommendation={recommendation} stale={stale} /></Section>
          <Section title="Pilihan lain yang juga cocok">
            {alternatives.length === 0
              ? <p className="m-0 text-sm leading-relaxed text-muted-foreground">Tidak ada pilihan lain yang lolos semua batasmu.</p>
              : <Claims claims={alternatives} {...claims} />}
          </Section>
          <Section title="Kapan hasil ini tidak berlaku lagi"><Claims claims={invalidationTriggers} {...claims} /></Section>
          {assumptions.length > 0 && <Section title="Asumsi yang dipakai"><Claims claims={assumptions} {...claims} /></Section>}
          <Section title="Kandidat yang diperiksa"><Candidates recommendation={recommendation} names={names} /></Section>
        </div>

        <div className="grid min-w-0 gap-12">
          <Section title="Keyakinan" explains="confidence">
            <Confidence level={confidence.level} reason="Seberapa lengkap dan baru datanya, bukan peluang untung." />
            <Claims claims={confidence.reasons} {...claims} />
          </Section>
          <Section title="Data yang dipakai">
            <dl className="m-0">
              <Row term="Harga tertua">{pricesFrom === null ? "Tidak memakai harga" : <DateTime value={pricesFrom.oldest} />}</Row>
              {pricesFrom !== null && <Row term="Harga terbaru"><DateTime value={pricesFrom.newest} /></Row>}
              {freshUntil !== null && <Row term="Harga berlaku sampai"><DateTime value={freshUntil} /></Row>}
              <Row term="Tinjau lagi paling lambat">{formatDate(reviewOn)}</Row>
            </dl>
            <Evidence facts={facts} names={names} />
          </Section>
          <Section title="Permintaanmu"><RequestFacts request={request} /></Section>
          <Section title="Jejak audit">
            <dl className="m-0">
              <Row term="Model AI">{versions.model ?? "Tidak dipakai"}</Row>
              {versions.prompt !== null && <Row term="Prompt">{versions.prompt}</Row>}
              {versions.answer !== null && <Row term="Bentuk jawaban AI">{versions.answer}</Row>}
              {versions.validator !== null && <Row term="Pemeriksa jawaban AI">{versions.validator}</Row>}
              <Row term="Kebijakan">{versions.policy}</Row>
              <Row term="Rumus">{versions.formula.split("+").join(", ")}</Row>
              <Row term="Bentuk hasil">{versions.schema}</Row>
              <Row term="Snapshot data">{versions.snapshot}</Row>
              <Row term="Disclaimer">versi {disclaimer.version}</Row>
              <Row term="ID">{recommendation.id}</Row>
            </dl>
          </Section>
        </div>
      </div>
    </div>
  );
}

function RequestFacts({ request: { amount, confirmedFreeCash, horizonMonths, assetClasses, constraints } }: Pick<Recommendation, "request">) {
  const { instrumentIds, excludedInstrumentIds, maxRiskLevel, committedPurchases } = constraints;
  return (
    <dl className="m-0">
      <Row term="Nominal">{formatMoney(amount)}</Row>
      <Row term="Kas bebas" explains="free-cash">{formatMoney(confirmedFreeCash)}</Row>
      {signOf(committedPurchases) > 0 && <Row term="Pembelian lain">{formatMoney(committedPurchases)}</Row>}
      <Row term="Jangka waktu" explains="investment-horizon">{describeHorizon(horizonMonths)}</Row>
      <Row term="Kelas aset" explains="asset-class">{assetClasses === null ? "Semua" : listNames(assetClasses.map((assetClass) => INSTRUMENT_CLASS_LABELS[assetClass]))}</Row>
      {instrumentIds !== null && <Row term="Hanya menilai">{instrumentIds.length} instrumen pilihanmu</Row>}
      {excludedInstrumentIds.length > 0 && <Row term="Dikecualikan">{excludedInstrumentIds.length} instrumen</Row>}
      {maxRiskLevel !== null && <Row term="Tingkat risiko" explains="risk-level">Paling tinggi {maxRiskLevel} dari 7</Row>}
    </dl>
  );
}

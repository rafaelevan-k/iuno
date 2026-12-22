"use client";

import Link from "next/link";
import { useState } from "react";
import { Money, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { OnboardingReminder } from "@/features/onboarding/onboarding-reminder";
import { CashIncompleteNotice } from "@/features/portfolio/cash-incomplete-notice";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatDateTime, formatPercent, formatPercentPoints, signOf } from "@/lib/format";
import { dashboardSnapshot, recommendation } from "@/lib/mock-data";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import styles from "./dashboard.module.css";

const periods = ["1B", "3B", "6B", "1T", "Semua"];
const chartPoints: Record<string, string> = {
  "1B": "0,77 8,73 17,75 25,66 34,69 42,57 50,60 58,48 67,51 75,38 84,42 92,31 100,24",
  "3B": "0,84 8,76 17,79 25,65 34,70 42,53 50,59 58,44 67,48 75,31 84,38 92,23 100,17",
  "6B": "0,87 8,83 17,74 25,78 34,64 42,69 50,49 58,55 67,41 75,46 84,27 92,31 100,14",
  "1T": "0,92 8,78 17,83 25,70 34,75 42,58 50,64 58,50 67,54 75,34 84,41 92,22 100,12",
  Semua: "0,96 8,92 17,82 25,86 34,70 42,76 50,56 58,63 67,48 75,51 84,32 92,36 100,15",
};

/** Marks what does not come from the ledger yet, so nobody plans around it. */
function ExampleTag() {
  return <mark className={styles.exampleTag}>Contoh</mark>;
}

function SectionHeading({ eyebrow, title, action, href, example = false }: { eyebrow?: string; title: string; action?: string; href?: string; example?: boolean }) {
  return (
    <div className={styles.sectionHeading}>
      <div>{eyebrow && <span>{eyebrow}</span>}<h2>{title}{example && <> <ExampleTag /></>}</h2></div>
      {action && href && <Link href={href}>{action}<Icon name="arrow" /></Link>}
    </div>
  );
}

export default function Dashboard() {
  const [period, setPeriod] = useState("3B");
  const [balanceVisible, setBalanceVisible] = useState(true);
  const { data: portfolioSummary, error, isFetching, refetch } = usePortfolioSummary();
  const snapshot = dashboardSnapshot;
  const connection = portfolioSummary
    ? { title: error ? "Belum diperbarui" : "Ledger tersambung", detail: `Data per ${formatDateTime(portfolioSummary.asOf)}` }
    : error ? { title: "Ledger tidak tersambung", detail: "Nilai portofolio belum tersedia" } : { title: "Menghubungkan ledger…", detail: "Memuat data terbaru" };
  const allocation = portfolioSummary?.allocation.map((item, index) => ({
    label: ({ cash: "Kas", money_market_fund: "Pasar uang", bond_fund: "Obligasi", equity_fund: "Reksa dana saham", government_bond: "SBN", corporate_bond: "Obligasi korporasi", equity: "Saham" } as Record<string, string>)[item.assetClass] ?? item.assetClass,
    value: item.percent,
    color: ["#f7faff", "#4b8dff", "#183562", "#78d6a2"][index % 4] ?? "#4b8dff",
  })) ?? [];
  // The API puts the largest one first.
  const largestDrift = portfolioSummary?.allocationDrift?.items[0];

  return (
    <div className={styles.dashboard}>
      <section className={styles.welcome}>
        <div>
          <span className={styles.date}>SENIN, 3 AGUSTUS 2026</span>
          <h1>Selamat malam, Rafael.</h1>
          <p>Tinjau konteks sebelum membuat keputusan baru.</p>
        </div>
        <div className={styles.freshness} data-connected={portfolioSummary !== undefined && !error}><i /><span><strong>{connection.title}</strong><small>{connection.detail}</small></span></div>
      </section>

      <OnboardingReminder />
      {error && <ErrorState title={portfolioSummary ? "Data terbaru belum dapat dimuat" : "Nilai portofolio belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {portfolioSummary && <CashIncompleteNotice gap={portfolioSummary.cashIncomplete} hideAmount={!balanceVisible} action={<Button asChild variant="secondary"><Link href="/portfolio?add=transaction">Catat setoran</Link></Button>} />}
      {portfolioSummary === undefined ? !error && <ContentSkeleton shape="overview" /> : <section className={styles.topGrid}>
        <article className={styles.portfolioCard}>
          <div className={styles.cardTop}>
            <span>Nilai portofolio</span>
            <button type="button" onClick={() => setBalanceVisible((visible) => !visible)} aria-label={balanceVisible ? "Sembunyikan nilai portofolio" : "Tampilkan nilai portofolio"}>
              {balanceVisible ? "Sembunyikan" : "Tampilkan"}
            </button>
          </div>
          <div className={styles.portfolioValue}>
            <strong>{balanceVisible ? <Money value={portfolioSummary.totalValue} /> : "Rp •••••••"}</strong>
            <span><Icon name="trend" className={signOf(portfolioSummary.unrealizedPnl) < 0 ? "-scale-y-100" : undefined} /> {balanceVisible ? <Money signed value={portfolioSummary.unrealizedPnl} /> : "Rp •••••"} unrealized</span>
          </div>
          <div className={styles.chartArea}>
            <ExampleTag />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Contoh grafik portofolio periode ${period}, bukan data milikmu`}>
              <defs>
                <linearGradient id="lineFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#4b8dff" stopOpacity=".28" />
                  <stop offset="1" stopColor="#4b8dff" stopOpacity="0" />
                </linearGradient>
              </defs>
              <polyline className={styles.chartGrid} points="0,25 100,25 100,50 0,50 0,75 100,75" />
              <polygon fill="url(#lineFill)" points={`0,100 ${chartPoints[period]} 100,100`} />
              <polyline className={styles.chartLine} points={chartPoints[period]} />
            </svg>
            <div className={styles.chartLabels}><span>Mei</span><span>Jun</span><span>Jul</span><span>Ags</span></div>
          </div>
          <div className={styles.portfolioFoot}>
            <div><span>Modal tercatat</span><strong>{balanceVisible ? <Money value={portfolioSummary.investedAmount} /> : "Rp •••••"}</strong></div>
            <div><span>Kas</span><strong>{balanceVisible ? <Money value={portfolioSummary.cashBalance} /> : "Rp •••••"}</strong></div>
            <div className={styles.periods}>{periods.map((item) => <button key={item} type="button" className={period === item ? styles.activePeriod : ""} onClick={() => setPeriod(item)}>{item}</button>)}</div>
          </div>
        </article>

        <article className={styles.orbitCard}>
          <div className={styles.cardTop}><span>Orbit alokasi</span><Link href="/portfolio">Detail <Icon name="arrow" /></Link></div>
          <div className={styles.orbitVisual}>
            <div className={styles.orbitRing} aria-label={`Alokasi aset: ${allocation.map((item) => `${item.label} ${formatPercent(item.value)}`).join(", ") || "belum tersedia"}`}>
              <div className={styles.orbitMoon}>
                <span><strong>{allocation.length}</strong>kelas aset</span>
              </div>
              <i className={styles.satelliteOne} /><i className={styles.satelliteTwo} />
            </div>
          </div>
          <div className={styles.allocationLegend}>
            {allocation.map((item) => (
              <div key={item.label}>
                <span><i style={{ background: item.color }} />{item.label}</span>
                <strong><Percent value={item.value} /></strong>
              </div>
            ))}
            {allocation.length === 0 && <p>Alokasi muncul setelah transaksi pertama dicatat.</p>}
          </div>
          {allocation.length > 0 && <div className={styles.driftNote}><Icon name="target" /><span>{largestDrift
            ? <><strong>Selisih terbesar dari target</strong><small>{ASSET_CLASS_LABELS[largestDrift.assetClass]}: {formatPercentPoints(largestDrift.driftPercent.replace(/^-/, ""))} {signOf(largestDrift.driftPercent) < 0 ? "di bawah" : "di atas"} target</small></>
            : <><strong>Belum ada target pembanding</strong><small>Selisih muncul setelah ada <Link href="/goals">tujuan aktif</Link></small></>}</span></div>}
        </article>
      </section>}

      <section className={styles.recommendationSection}>
        <SectionHeading eyebrow="Decision brief terbaru" title="Keputusan yang perlu kamu pahami" example action="Lihat riwayat" href="/recommendations/demo" />
        <article className={styles.recommendationCard}>
          <div className={styles.recommendationGlow} aria-hidden="true" />
          <div className={styles.actionColumn}>
            <span className={styles.actionBadge}><i />{recommendation.label}</span>
            <h3>{recommendation.title}</h3>
            <p>{recommendation.summary}</p>
            <div className={styles.facts}>{recommendation.facts.map((fact) => <span key={fact}><Icon name="check" />{fact}</span>)}</div>
          </div>
          <div className={styles.nominalColumn}>
            <span>Rencana nominal</span>
            <strong><Money value={recommendation.available} /></strong>
            <small>Dialokasikan ke bucket likuid</small>
            <div><span>Gap minimum beli</span><strong><Money value={recommendation.minimumGap} /></strong></div>
          </div>
          <div className={styles.confidenceColumn}>
            <div><span>Confidence</span><strong>{recommendation.confidence}</strong></div>
            <div><span>Tinjau kembali</span><strong>{recommendation.reviewDate}</strong></div>
            <Link href="/recommendations/demo">Buka penjelasan lengkap <Icon name="arrow" /></Link>
          </div>
        </article>
      </section>

      <section className={styles.bottomGrid}>
        <article className={styles.goalCard}>
          <SectionHeading eyebrow="Tujuan utama" title={snapshot.goal.name} example action="Kelola" href="/goals" />
          <div className={styles.goalProgress}>
            <div><strong><Percent value={snapshot.goal.progress} /></strong><span>tercapai</span></div>
            <div className={styles.progressTrack}><i style={{ width: `${snapshot.goal.progress}%` }} /></div>
          </div>
          <div className={styles.goalFigures}>
            <div><span>Terkumpul</span><strong><Money value={snapshot.goal.current} /></strong></div>
            <div><span>Target</span><strong><Money value={snapshot.goal.target} /></strong></div>
            <div><span>Tenggat</span><strong>{snapshot.goal.date}</strong></div>
          </div>
          <div className={styles.moonPath} aria-hidden="true"><i /><i /><i /><i /><span /></div>
        </article>

        <article className={styles.contributionCard}>
          <SectionHeading eyebrow="Ritme bulan ini" title="Kontribusi rutin" example />
          <div className={styles.contributionAmount}><strong><Money value={snapshot.contribution.current} /></strong><span>dari <Money value={snapshot.contribution.target} /></span></div>
          <div className={styles.contributionTrack}><i /></div>
          <div className={styles.streak}><Icon name="moon" /><span><strong>{snapshot.contribution.streak} bulan konsisten</strong><small>Ritmemu membantu mengurangi keputusan impulsif.</small></span></div>
          <Link className={styles.secondaryButton} href="/portfolio?add=contribution">Catat kontribusi <Icon name="plus" /></Link>
        </article>
      </section>

      {portfolioSummary && <section className={styles.holdingsSection}>
        <SectionHeading eyebrow="Snapshot portofolio" title="Kepemilikan" action="Lihat semua" href="/portfolio" />
        <div className={styles.holdingsTable}>
          <div className={styles.tableHead}><span>Instrumen</span><span>Kelas</span><span>Nilai kini</span><span>Laba/rugi</span><span /></div>
          {portfolioSummary.holdings.map((holding) => (
            <Link href="/portfolio" key={holding.instrument.id} className={styles.holdingRow}>
              <span className={styles.instrument}><i>{(holding.instrument.symbol ?? "IU").slice(0, 2)}</i><span><strong>{holding.instrument.name}</strong><small>{holding.instrument.symbol ?? "MANUAL"}</small></span></span>
              <span className={styles.assetClass}>{holding.instrument.assetClass.replaceAll("_", " ")}</span>
              <strong><Money value={holding.currentValue} /></strong>
              <span><Money signed value={holding.unrealizedPnl} /></span>
              <Icon name="chevron" />
            </Link>
          ))}
          {portfolioSummary.holdings.length === 0 && <EmptyState title="Belum ada kepemilikan" description="Kepemilikan muncul setelah pembelian pertama dicatat." action={<Button asChild variant="secondary"><Link href="/portfolio">Buka Portofolio</Link></Button>} />}
        </div>
      </section>}

      <footer className={styles.disclaimer}>
        <Icon name="shield" />
        <p><strong>Iuno adalah alat bantu keputusan.</strong> Bukan penasihat investasi, tidak menjamin hasil, dan tidak mengeksekusi transaksi. Keputusan akhir dan verifikasi tetap milikmu.</p>
      </footer>
    </div>
  );
}

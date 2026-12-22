"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Money, Percent } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { formatDateTime, formatPercent, signOf } from "@/lib/format";
import { dashboardSnapshot, holdings, recommendation } from "@/lib/mock-data";
import { getPortfolioSummary, type PortfolioSummary } from "@/lib/iuno-api";
import styles from "./dashboard.module.css";

const periods = ["1B", "3B", "6B", "1T", "Semua"];
const chartPoints: Record<string, string> = {
  "1B": "0,77 8,73 17,75 25,66 34,69 42,57 50,60 58,48 67,51 75,38 84,42 92,31 100,24",
  "3B": "0,84 8,76 17,79 25,65 34,70 42,53 50,59 58,44 67,48 75,31 84,38 92,23 100,17",
  "6B": "0,87 8,83 17,74 25,78 34,64 42,69 50,49 58,55 67,41 75,46 84,27 92,31 100,14",
  "1T": "0,92 8,78 17,83 25,70 34,75 42,58 50,64 58,50 67,54 75,34 84,41 92,22 100,12",
  Semua: "0,96 8,92 17,82 25,86 34,70 42,76 50,56 58,63 67,48 75,51 84,32 92,36 100,15",
};

function SectionHeading({ eyebrow, title, action, href }: { eyebrow?: string; title: string; action?: string; href?: string }) {
  return (
    <div className={styles.sectionHeading}>
      <div>{eyebrow && <span>{eyebrow}</span>}<h2>{title}</h2></div>
      {action && href && <Link href={href}>{action}<Icon name="arrow" /></Link>}
    </div>
  );
}

export default function Dashboard() {
  const [period, setPeriod] = useState("3B");
  const [balanceVisible, setBalanceVisible] = useState(true);
  const [portfolioSummary, setPortfolioSummary] = useState<PortfolioSummary | null>(null);
  const [portfolioStatus, setPortfolioStatus] = useState("Menghubungkan ledger…");
  const snapshot = dashboardSnapshot;
  const portfolioValue = portfolioSummary?.totalValue ?? snapshot.portfolio.value;
  const portfolioGain = portfolioSummary?.unrealizedPnl ?? snapshot.portfolio.gain;
  const portfolioInvested = portfolioSummary?.investedAmount ?? snapshot.portfolio.invested;
  const liveAllocation = portfolioSummary?.allocation.map((item, index) => ({
    label: ({ cash: "Kas", money_market_fund: "Pasar uang", bond_fund: "Obligasi", equity_fund: "Reksa dana saham", government_bond: "SBN", corporate_bond: "Obligasi korporasi", equity: "Saham" } as Record<string, string>)[item.assetClass] ?? item.assetClass,
    value: item.percent,
    color: ["#f7faff", "#4b8dff", "#183562", "#78d6a2"][index % 4] ?? "#4b8dff",
  })) ?? snapshot.allocation;

  useEffect(() => {
    let active = true;
    getPortfolioSummary().then((summary) => {
      if (!active) return;
      setPortfolioSummary(summary);
      setPortfolioStatus(`Ledger · ${formatDateTime(summary.asOf)}`);
    }).catch(() => {
      if (active) setPortfolioStatus("Backend belum tersambung · menampilkan pratinjau");
    });
    return () => { active = false; };
  }, []);

  return (
    <div className={styles.dashboard}>
      <section className={styles.welcome}>
        <div>
          <span className={styles.date}>SENIN, 3 AGUSTUS 2026</span>
          <h1>Selamat malam, Rafael.</h1>
          <p>Ringkasanmu tersambung ke ledger. Tinjau konteks sebelum membuat keputusan baru.</p>
        </div>
        <div className={styles.freshness}><i /><span><strong>{portfolioSummary ? "Ledger tersinkron" : "Status data"}</strong><small>{portfolioStatus}</small></span></div>
      </section>

      <section className={styles.topGrid}>
        <article className={styles.portfolioCard}>
          <div className={styles.cardTop}>
            <span>Nilai portofolio</span>
            <button type="button" onClick={() => setBalanceVisible((visible) => !visible)} aria-label={balanceVisible ? "Sembunyikan nilai portofolio" : "Tampilkan nilai portofolio"}>
              {balanceVisible ? "Sembunyikan" : "Tampilkan"}
            </button>
          </div>
          <div className={styles.portfolioValue}>
            <strong>{balanceVisible ? <Money value={portfolioValue} /> : "Rp •••••••"}</strong>
            <span><Icon name="trend" className={signOf(portfolioGain) < 0 ? "-scale-y-100" : undefined} /> {balanceVisible ? <Money signed value={portfolioGain} /> : "Rp •••••"} unrealized</span>
          </div>
          <div className={styles.chartArea} aria-label={`Grafik perubahan portofolio periode ${period}`}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img">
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
            <div><span>Modal tercatat</span><strong>{balanceVisible ? <Money value={portfolioInvested} /> : "Rp •••••"}</strong></div>
            <div><span>Unrealized P/L</span><strong>{balanceVisible ? <Money signed value={portfolioGain} /> : "Rp •••••"}</strong></div>
            <div className={styles.periods}>{periods.map((item) => <button key={item} type="button" className={period === item ? styles.activePeriod : ""} onClick={() => setPeriod(item)}>{item}</button>)}</div>
          </div>
        </article>

        <article className={styles.orbitCard}>
          <div className={styles.cardTop}><span>Orbit alokasi</span><Link href="/portfolio">Detail <Icon name="arrow" /></Link></div>
          <div className={styles.orbitVisual}>
            <div className={styles.orbitRing} aria-label={`Alokasi aset: ${liveAllocation.map((item) => `${item.label} ${formatPercent(item.value)}`).join(", ") || "belum tersedia"}`}>
              <div className={styles.orbitMoon}>
                <span><strong>{liveAllocation.length}</strong>kelas aset</span>
              </div>
              <i className={styles.satelliteOne} /><i className={styles.satelliteTwo} />
            </div>
          </div>
          <div className={styles.allocationLegend}>
            {liveAllocation.map((item) => (
              <div key={item.label}>
                <span><i style={{ background: item.color }} />{item.label}</span>
                <strong><Percent value={item.value} /></strong>
              </div>
            ))}
          </div>
          <div className={styles.driftNote}><Icon name="shield" /><span><strong>Alokasi masih dalam batas</strong><small>Drift tertinggi 3,2% · batas 5%</small></span></div>
        </article>
      </section>

      <section className={styles.recommendationSection}>
        <SectionHeading eyebrow="Decision brief terbaru" title="Keputusan yang perlu kamu pahami" action="Lihat riwayat" href="/recommendations/demo" />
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
          <SectionHeading eyebrow="Tujuan utama" title={snapshot.goal.name} action="Kelola" href="/goals" />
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
          <SectionHeading eyebrow="Ritme bulan ini" title="Kontribusi rutin" />
          <div className={styles.contributionAmount}><strong><Money value={snapshot.contribution.current} /></strong><span>dari <Money value={snapshot.contribution.target} /></span></div>
          <div className={styles.contributionTrack}><i /></div>
          <div className={styles.streak}><Icon name="moon" /><span><strong>{snapshot.contribution.streak} bulan konsisten</strong><small>Ritmemu membantu mengurangi keputusan impulsif.</small></span></div>
          <Link className={styles.secondaryButton} href="/portfolio?add=contribution">Catat kontribusi <Icon name="plus" /></Link>
        </article>
      </section>

      <section className={styles.holdingsSection}>
        <SectionHeading eyebrow="Snapshot portofolio" title="Kepemilikan" action="Lihat semua" href="/portfolio" />
        <div className={styles.holdingsTable}>
          <div className={styles.tableHead}><span>Instrumen</span><span>Kelas</span><span>Nilai kini</span><span>Hari ini</span><span /></div>
          {portfolioSummary === null ? holdings.map((holding, index) => (
            <Link href="/portfolio" key={holding.code} className={styles.holdingRow}>
              <span className={styles.instrument}><i>{index === 0 ? "PU" : index === 1 ? "OB" : "KS"}</i><span><strong>{holding.name}</strong><small>{holding.code}</small></span></span>
              <span className={styles.assetClass}>{holding.class}</span>
              <strong><Money value={holding.value} /></strong>
              <span><Percent signed value={holding.change} /></span>
              <Icon name="chevron" />
            </Link>
          )) : portfolioSummary.holdings.map((holding) => (
            <Link href="/portfolio" key={holding.instrument.id} className={styles.holdingRow}>
              <span className={styles.instrument}><i>{(holding.instrument.symbol ?? "IU").slice(0, 2)}</i><span><strong>{holding.instrument.name}</strong><small>{holding.instrument.symbol ?? "MANUAL"}</small></span></span>
              <span className={styles.assetClass}>{holding.instrument.assetClass.replaceAll("_", " ")}</span>
              <strong><Money value={holding.currentValue} /></strong>
              <span><Money signed value={holding.unrealizedPnl} /></span>
              <Icon name="chevron" />
            </Link>
          ))}
          {portfolioSummary !== null && portfolioSummary.holdings.length === 0 && <div className={styles.emptyHoldings}>Belum ada kepemilikan aktif. <Link href="/portfolio">Catat transaksi pertama</Link>.</div>}
        </div>
      </section>

      <footer className={styles.disclaimer}>
        <Icon name="shield" />
        <p><strong>Iuno adalah alat bantu keputusan.</strong> Bukan penasihat investasi, tidak menjamin hasil, dan tidak mengeksekusi transaksi. Keputusan akhir dan verifikasi tetap milikmu.</p>
      </footer>
    </div>
  );
}

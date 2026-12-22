"use client";

import { useEffect, useState } from "react";
import { getAccount } from "@/lib/auth/client";
import { HOME, loginPath } from "@/lib/auth/redirect";
import styles from "./landing-page.module.css";

const scenarios = [
  {
    amount: "Rp200 rb",
    raw: "200.000",
    action: "KUMPULKAN KAS",
    tone: "amber",
    headline: "Belum perlu memaksa beli.",
    detail:
      "Minimum lot dan buffer kas belum aman. Simpan kontribusi di bucket likuid sambil menunggu nominal feasible.",
    allocation: "Rp200.000",
    allocationLabel: "Bucket likuid",
    gap: "Rp240.000",
    confidence: "Sedang",
  },
  {
    amount: "Rp500 rb",
    raw: "500.000",
    action: "JAGA ALOKASI",
    tone: "blue",
    headline: "Tambah tanpa mengubah ritme.",
    detail:
      "Kontribusi cukup untuk memperkuat aset defensif dan menjaga portofolio tetap dekat dengan target risiko.",
    allocation: "Rp350.000",
    allocationLabel: "Pendapatan tetap",
    gap: "Rp150.000",
    confidence: "Tinggi",
  },
  {
    amount: "Rp1 jt",
    raw: "1.000.000",
    action: "PERTIMBANGKAN BELI",
    tone: "mint",
    headline: "Ada ruang untuk bertumbuh.",
    detail:
      "Dana darurat aman dan satu kandidat lolos minimum transaksi, batas konsentrasi, serta horizon tujuan.",
    allocation: "Rp740.000",
    allocationLabel: "Kandidat terpilih",
    gap: "Rp260.000",
    confidence: "Tinggi",
  },
] as const;

const lenses = [
  {
    id: "portfolio",
    label: "Portofolio",
    title: "Semua kepemilikan, satu konteks.",
    copy: "Lihat alokasi, drawdown, biaya, dan konsentrasi tanpa kehilangan hubungan dengan tujuanmu.",
    metric: "18,4%",
    metricLabel: "Alokasi obligasi",
    rows: [
      ["Pasar uang", "54%"],
      ["Obligasi", "18%"],
      ["Kas tujuan", "28%"],
    ],
  },
  {
    id: "goals",
    label: "Tujuan",
    title: "Uang punya tanggal dan pekerjaan.",
    copy: "Setiap rekomendasi memahami horizon, prioritas, dan kapan dana itu perlu kembali likuid.",
    metric: "7,2 th",
    metricLabel: "Horizon tertimbang",
    rows: [
      ["Dana dekat", "Aman"],
      ["Pendidikan", "Sesuai"],
      ["Jangka panjang", "Perlu isi"],
    ],
  },
  {
    id: "behavior",
    label: "Perilaku",
    title: "Keputusan yang juga mengenal dirimu.",
    copy: "Jurnal dan riwayat keputusan membantu mengenali FOMO atau risk drift—tanpa menghakimi.",
    metric: "12 hari",
    metricLabel: "Sejak keputusan impulsif",
    rows: [
      ["Konsistensi rencana", "Baik"],
      ["Budget drift", "Tidak ada"],
      ["Cooling-off", "Aktif"],
    ],
  },
] as const;

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="M4 10h11M11 5l5 5-5 5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="m4.5 10.5 3.2 3.2 7.8-8" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M12 2c.7 5.3 3.3 8 8 8-4.7 0-7.3 2.7-8 8-.7-5.3-3.3-8-8-8 4.7 0 7.3-2.7 8-8Z" />
      <path d="M19 16c.2 2 1.2 3 3 3-1.8 0-2.8 1-3 3-.2-2-1.2-3-3-3 1.8 0 2.8-1 3-3Z" />
    </svg>
  );
}

export default function LandingPage() {
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [activeLens, setActiveLens] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const scenario = scenarios[scenarioIndex];
  const lens = lenses[activeLens];

  useEffect(() => {
    // Without an answer the visitor counts as signed out; the sign-in page checks again.
    getAccount().then((account) => setSignedIn(account !== null), () => undefined);
  }, []);

  const productHref = signedIn ? HOME : loginPath();

  useEffect(() => {
    const targets = document.querySelectorAll<HTMLElement>("[data-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.visible = "true";
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14 },
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  return (
    <div className={styles.siteShell}>
      <header className={styles.header}>
        <a className={styles.brand} href="#top" aria-label="Iuno, kembali ke atas">
          <span className={styles.brandMark} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>Iuno</span>
        </a>

        <nav className={styles.desktopNav} aria-label="Navigasi utama">
          <a href="#cara-kerja">Cara kerja</a>
          <a href="#fitur">Fitur</a>
          <a href="#prinsip">Prinsip</a>
        </nav>

        <a className={styles.headerCta} href={productHref}>
          {signedIn ? "Buka ruang keputusan" : "Masuk ke ruang keputusan"}
          <ArrowIcon />
        </a>

        <button
          className={styles.menuButton}
          type="button"
          aria-label={menuOpen ? "Tutup menu" : "Buka menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span />
          <span />
        </button>

        {menuOpen && (
          <nav className={styles.mobileNav} aria-label="Navigasi mobile">
            <a href="#cara-kerja" onClick={() => setMenuOpen(false)}>
              Cara kerja
            </a>
            <a href="#fitur" onClick={() => setMenuOpen(false)}>
              Fitur
            </a>
            <a href="#prinsip" onClick={() => setMenuOpen(false)}>
              Prinsip
            </a>
            <a href={productHref} onClick={() => setMenuOpen(false)}>
              {signedIn ? "Buka ruang keputusan" : "Masuk"} <ArrowIcon />
            </a>
          </nav>
        )}
      </header>

      <main>
        <section className={styles.hero} id="top">
          <div className={styles.heroGlow} aria-hidden="true" />
          <div className={styles.heroCopy}>
            <div className={styles.eyebrow}>
              <SparkIcon />
              AI-assisted, human-decided
            </div>
            <h1>
              Bukan sinyal beli.
              <em>Ruang untuk berpikir jernih.</em>
            </h1>
            <p className={styles.heroLead}>
              Iuno menghubungkan budget, tujuan, portofolio, dan risikomu—lalu
              menunjukkan keputusan yang benar-benar bisa dijalankan, lengkap dengan
              alasan dan batasnya.
            </p>
            <div className={styles.heroActions}>
              <a className={styles.primaryButton} href="#decision-demo">
                Coba simulasi keputusan
                <ArrowIcon />
              </a>
              <a className={styles.textLink} href="#cara-kerja">
                Lihat cara Iuno berpikir
              </a>
            </div>
            <div className={styles.heroTrust}>
              <span><CheckIcon /> Tidak pernah auto-trading</span>
              <span><CheckIcon /> Angka dapat ditelusuri</span>
            </div>
          </div>

          <div className={styles.decisionStage} id="decision-demo">
            <div className={styles.orbit} aria-hidden="true">
              <span className={styles.orbitDotOne} />
              <span className={styles.orbitDotTwo} />
            </div>
            <div className={styles.decisionCard}>
              <div className={styles.cardTopline}>
                <span>Decision brief</span>
                <span className={styles.liveStatus}><i /> DATA EOD VALID</span>
              </div>

              <div className={styles.budgetControl}>
                <div>
                  <span>Kontribusi bulan ini</span>
                  <strong>Rp{scenario.raw}</strong>
                </div>
                <div className={styles.segmentedControl} aria-label="Pilih nominal simulasi">
                  {scenarios.map((item, index) => (
                    <button
                      key={item.amount}
                      type="button"
                      className={index === scenarioIndex ? styles.activeSegment : ""}
                      aria-pressed={index === scenarioIndex}
                      onClick={() => setScenarioIndex(index)}
                    >
                      {item.amount}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`${styles.recommendation} ${scenario.tone === "amber" ? "" : styles[scenario.tone]}`}
                key={scenario.action}
              >
                <div className={styles.recommendationHeader}>
                  <span>{scenario.action}</span>
                  <small>Confidence · {scenario.confidence}</small>
                </div>
                <h2>{scenario.headline}</h2>
                <p>{scenario.detail}</p>
              </div>

              <div className={styles.allocationGrid}>
                <div>
                  <span>{scenario.allocationLabel}</span>
                  <strong>{scenario.allocation}</strong>
                </div>
                <div>
                  <span>{scenarioIndex === 0 ? "Gap minimum" : "Sisa buffer"}</span>
                  <strong>{scenario.gap}</strong>
                </div>
              </div>

              <div className={styles.evidenceRow}>
                <span><i /> Budget terverifikasi</span>
                <span><i /> Risiko sesuai</span>
                <a href="#prinsip" aria-label="Lihat semua bukti">4 bukti <ArrowIcon /></a>
              </div>
            </div>

            <div className={styles.floatingNote}>
              <span>Guardrail aktif</span>
              Dana darurat diperiksa lebih dulu
            </div>
          </div>
        </section>

        <section className={styles.proofBar} aria-label="Prinsip utama Iuno">
          <div><strong>Nominal-aware</strong><span>Bekerja dengan rupiah yang nyata</span></div>
          <div><strong>Evidence-led</strong><span>Alasan terhubung ke sumber</span></div>
          <div><strong>Freshness visible</strong><span>Selalu tahu umur data</span></div>
          <div><strong>You stay in control</strong><span>Keputusan akhir tetap milikmu</span></div>
        </section>

        <section className={styles.manifesto} id="prinsip">
          <div className={styles.sectionTag} data-reveal>
            <span>Prinsip Iuno</span>
            <span>Safety before ranking</span>
          </div>
          <div className={styles.manifestoGrid}>
            <h2 data-reveal>
              Pertanyaan pertama bukan
              <em>“mana yang paling untung?”</em>
            </h2>
            <div className={styles.manifestoBody} data-reveal>
              <p>
                Tapi: apakah keputusan ini cocok dengan hidupmu sekarang? Iuno memulai
                dari kapasitas finansial, kebutuhan likuiditas, dan batas risiko sebelum
                membandingkan produk.
              </p>
              <a className={styles.textLink} href="#cara-kerja">
                Ikuti alur pengambilan keputusan <ArrowIcon />
              </a>
            </div>
          </div>
        </section>

        <section className={styles.pipelineSection} id="cara-kerja">
          <div className={styles.pipelineIntro} data-reveal>
            <div className={styles.sectionTag}>Cara Iuno berpikir</div>
            <h2>Dari keadaanmu, menuju keputusan yang bisa dipertanggungjawabkan.</h2>
            <p>
              Mesin deterministik menghitung. AI membantu menjelaskan dan menguji
              konsistensi. Tidak ada angka yang diciptakan untuk terdengar meyakinkan.
            </p>
          </div>

          <div className={styles.pipeline} data-reveal>
            <article>
              <span className={styles.stepIndex}>01</span>
              <div className={styles.stepGlyph}><span /><span /><span /></div>
              <h3>Kenali batas aman</h3>
              <p>Budget, dana darurat, horizon, likuiditas, dan profil risiko dibaca sebagai satu konteks.</p>
              <small>Financial baseline</small>
            </article>
            <article>
              <span className={styles.stepIndex}>02</span>
              <div className={styles.stepGlyph}><i /><i /><i /></div>
              <h3>Saring yang feasible</h3>
              <p>Minimum pembelian, fee, kualitas data, dan konsentrasi menutup opsi yang tak layak.</p>
              <small>Eligibility engine</small>
            </article>
            <article>
              <span className={styles.stepIndex}>03</span>
              <div className={styles.stepGlyph}><b /><b /><b /></div>
              <h3>Jelaskan dengan bukti</h3>
              <p>Iuno menyusun alasan, risiko, asumsi, serta kondisi yang dapat mengubah rekomendasi.</p>
              <small>Grounded synthesis</small>
            </article>
          </div>
        </section>

        <section className={styles.lensesSection} id="fitur">
          <div className={styles.lensesCopy} data-reveal>
            <div className={styles.sectionTag}>Satu sistem, tiga lensa</div>
            <h2>Angka saja tidak cukup. Konteks yang membuatnya berguna.</h2>
            <div className={styles.lensTabs} role="tablist" aria-label="Pilih lensa analisis">
              {lenses.map((item, index) => (
                <button
                  key={item.id}
                  id={`tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={activeLens === index}
                  aria-controls="lens-panel"
                  className={activeLens === index ? styles.activeLens : ""}
                  onClick={() => setActiveLens(index)}
                >
                  <span>0{index + 1}</span>
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={styles.lensPanel}
            id="lens-panel"
            role="tabpanel"
            aria-labelledby={`tab-${lens.id}`}
            data-reveal
          >
            <div className={styles.lensPanelTop} key={lens.id}>
              <span>{lens.label}</span>
              <span>Snapshot · 03 Agu 2026</span>
            </div>
            <div className={styles.lensMetric}>
              <div>
                <strong>{lens.metric}</strong>
                <span>{lens.metricLabel}</span>
              </div>
              <div className={styles.ringGraphic} aria-hidden="true">
                <i />
                <span>IUNO<br />VIEW</span>
              </div>
            </div>
            <h3>{lens.title}</h3>
            <p>{lens.copy}</p>
            <div className={styles.lensRows}>
              {lens.rows.map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.assistantSection}>
          <div className={styles.assistantVisual} data-reveal>
            <div className={styles.chatHeader}>
              <div className={styles.brandMark} aria-hidden="true"><i /><i /><i /></div>
              <div><strong>Iuno Assistant</strong><span>Menjawab dari datamu</span></div>
              <span className={styles.privateBadge}>Privat</span>
            </div>
            <div className={styles.userBubble}>
              RDO saya turun lagi. Haruskah saya jual sekarang?
            </div>
            <div className={styles.assistantAnswer}>
              <span className={styles.answerLabel}><SparkIcon /> Sebelum memutuskan</span>
              <p>
                Penurunan ini belum melewati batas tesis yang kamu tetapkan. Namun,
                durasinya membuat portofolio lebih sensitif jika suku bunga naik lagi.
              </p>
              <div className={styles.answerFacts}>
                <span>Drawdown <strong>−2,8%</strong></span>
                <span>Review thesis <strong>12 hari</strong></span>
                <span>Data <strong>EOD valid</strong></span>
              </div>
              <a href="#prinsip">Buka analisis lengkap <ArrowIcon /></a>
            </div>
            <div className={styles.chatFootnote}>3 calculated facts · 2 sources · policy v1.4</div>
          </div>

          <div className={styles.assistantCopy} data-reveal>
            <div className={styles.sectionTag}>AI yang tahu batas</div>
            <h2>Jernih saat pasar membuat pikiran bising.</h2>
            <p>
              Iuno tidak menebak masa depan. Ia membantu memisahkan fakta, inferensi,
              dan emosi—lalu menunjukkan apa yang perlu kamu verifikasi sebelum bertindak.
            </p>
            <ul>
              <li><CheckIcon /><span><strong>Angka tetap deterministik.</strong> AI tidak boleh mengubah calculated facts.</span></li>
              <li><CheckIcon /><span><strong>Ketidakpastian terlihat.</strong> Asumsi, freshness, dan confidence selalu ditampilkan.</span></li>
              <li><CheckIcon /><span><strong>Tidak memaksa beli.</strong> Menahan atau mengumpulkan kas adalah hasil yang valid.</span></li>
            </ul>
          </div>
        </section>

        <section className={styles.controlSection}>
          <div className={styles.controlHeader} data-reveal>
            <div className={styles.sectionTag}>Kendali tetap milikmu</div>
            <h2>Personal, privat, dan dapat dikoreksi.</h2>
          </div>
          <div className={styles.controlGrid} data-reveal>
            <article>
              <span className={styles.controlSymbol}>↗</span>
              <h3>Lihat jejaknya</h3>
              <p>Setiap saran menyimpan sumber data, timestamp, versi formula, dan alasan yang digunakan.</p>
            </article>
            <article>
              <span className={styles.controlSymbol}>◎</span>
              <h3>Koreksi asumsi</h3>
              <p>Tandai insight perilaku yang keliru, ubah preferensi, atau hapus seluruh sinyal sensitif.</p>
            </article>
            <article>
              <span className={styles.controlSymbol}>⌁</span>
              <h3>Tetap berguna offline</h3>
              <p>Baca snapshot terakhir dan catat jurnal atau transaksi draft saat koneksi terputus.</p>
            </article>
          </div>
        </section>

        <section className={styles.finalCta} id="mulai">
          <div className={styles.finalCtaInner} data-reveal>
            <div className={styles.ctaOrb} aria-hidden="true"><span /><span /><span /></div>
            <div>
              <span className={styles.sectionTag}>Mulai dari keadaanmu hari ini</span>
              <h2>Investasi lebih tenang.<br /><em>Keputusan lebih utuh.</em></h2>
            </div>
            <div className={styles.finalAction}>
              <p>Bangun baseline finansialmu dan lihat apa yang benar-benar feasible.</p>
              <a className={styles.lightButton} href="/onboarding">
                Mulai siapkan Iuno <ArrowIcon />
              </a>
              <small>Decision-support, bukan penasihat investasi atau auto-trading.</small>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <a className={styles.brand} href="#top" aria-label="Iuno, kembali ke atas">
          <span className={styles.brandMark} aria-hidden="true"><i /><i /><i /></span>
          <span>Iuno</span>
        </a>
        <p>Asisten keputusan investasi personal yang disiplin, transparan, dan sadar nominal.</p>
        <div>
          <a href="#prinsip">Prinsip</a>
          <a href="#cara-kerja">Cara kerja</a>
          <a href="#fitur">Privasi</a>
        </div>
        <span>© 2026 Iuno</span>
      </footer>
    </div>
  );
}

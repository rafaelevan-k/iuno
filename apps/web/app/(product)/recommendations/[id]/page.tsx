import Link from "next/link";
import { Icon } from "@/components/icons";
import styles from "./recommendation.module.css";

export default async function RecommendationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className={styles.page}>
      <Link className={styles.back} href="/dashboard">← Kembali ke ringkasan</Link>
      <header><div><span>Decision brief · {id === "demo" ? "REC-030826-01" : id}</span><h1>Belum perlu memaksa beli.</h1><p>Rekomendasi dibuat dari snapshot data dan baseline yang dikunci pada saat permintaan.</p></div><div className={styles.action}><i />ACCUMULATE CASH</div></header>
      <section className={styles.summary}>
        <article><span>Nominal tersedia</span><strong>Rp200.000</strong><small>Budget terkonfirmasi</small></article>
        <article><span>Rencana</span><strong>100% likuid</strong><small>Sambil menunggu minimum feasible</small></article>
        <article><span>Confidence</span><strong>Sedang</strong><small>1 kebutuhan kas belum dikonfirmasi</small></article>
        <article><span>Data as of</span><strong>03 Agu</strong><small>18.02 WIB · EOD valid</small></article>
      </section>
      <div className={styles.grid}>
        <main>
          <section><span className={styles.label}>Alasan utama</span><h2>Nominal belum cukup untuk membeli tanpa mengorbankan buffer.</h2><p>Tidak ada kandidat saham yang lolos minimum lot, biaya, dan batas kas. Menempatkan kontribusi bulan ini di bucket likuid menjaga dana tetap produktif tanpa memaksa keputusan yang belum feasible.</p><div className={styles.evidence}><span><Icon name="check" />FACT-BUDGET-032</span><span><Icon name="check" />FACT-MINLOT-118</span><span><Icon name="check" />FACT-BUFFER-014</span></div></section>
          <section><span className={styles.label}>Apa yang dapat mengubah hasil</span>{["Budget tersedia bertambah setidaknya Rp240.000.","Minimum transaksi kandidat turun atau harga mengubah kebutuhan lot.","Target, horizon, atau kebutuhan likuiditas diperbarui.","Allocation drift membuka ruang pada aset berisiko."].map((text,i)=><div className={styles.trigger} key={text}><i>0{i+1}</i><p>{text}</p></div>)}</section>
          <section><span className={styles.label}>Risiko & asumsi</span><div className={styles.riskGrid}><article><h3>Risiko</h3><p>NAB bucket likuid tetap dapat berfluktuasi dan data produk perlu diperbarui sebelum transaksi eksternal.</p></article><article><h3>Asumsi terbuka</h3><p>Tidak ada kebutuhan kas mendadak sebelum kontribusi berikutnya. Konfirmasikan agar confidence meningkat.</p></article></div></section>
        </main>
        <aside><span className={styles.label}>Jejak audit</span>{[["Snapshot","SNP-20260803-1810"],["Policy","nominal-policy v1.4"],["Formula","optimizer v0.8"],["Model","gpt-5.6-sol"],["Prompt","explanation v1.2"],["Validator","Lulus · 14 checks"]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}<Link href="/assistant">Diskusikan rekomendasi <Icon name="arrow" /></Link></aside>
      </div>
      <footer><Icon name="shield" /><span><strong>Decision-support, bukan instruksi transaksi.</strong> Verifikasi data dan putuskan secara eksplisit di platform yang kamu gunakan.</span></footer>
    </div>
  );
}

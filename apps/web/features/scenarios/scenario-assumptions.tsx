import type { ScenarioResult } from "@iuno/contracts";
import { Icon } from "@/components/icons";
import { DateTime, Percent } from "@/components/data/values";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatPercent, signOf } from "@/lib/format";

const CLASSES = Object.keys(ASSET_CLASS_LABELS) as (keyof typeof ASSET_CLASS_LABELS)[];

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="grid gap-1.5 border-t border-border pt-4">
    <h3 className="m-0 text-sm font-strong">{title}</h3>
    {children}
  </section>
);

/** What the figures rest on. Only what matters for this scenario, except for what always holds. */
export function ScenarioAssumptions({ result: { assumptions, parameters, calculatedAt } }: { result: ScenarioResult }) {
  const { marketSensitivity, annualReturnPercent, version } = assumptions;
  return (
    <aside aria-labelledby="scenario-assumptions" className="grid content-start gap-4 rounded-xl border border-border bg-panel p-4 text-sm leading-relaxed xs:p-5 xl:sticky xl:top-24">
      <h2 id="scenario-assumptions" className="m-0 font-display text-xl font-normal tracking-title">Asumsi yang dipakai</h2>
      <p className="m-0 flex items-start gap-3"><Icon name="info" className="mt-1 size-4 shrink-0 text-iuno-blue-soft" /><span><strong className="font-strong">Ini simulasi, bukan perkiraan.</strong> Angkanya menjawab “bagaimana kalau”, bukan apa yang akan terjadi. Kejadian sebenarnya bisa lebih buruk.</span></p>
      {signOf(parameters.marketDropPercent) > 0 && (
        <Part title="Kalau harga saham turun">
          <p className="m-0 text-muted-foreground">Setiap kelas aset turun sebesar bagian ini dari penurunan saham. Semua saham dianggap turun sama besar.</p>
          <dl aria-label="Bagian dari penurunan saham" className="m-0 grid gap-1">
            {CLASSES.map((assetClass) => (
              <div key={assetClass} className="flex justify-between gap-4"><dt className="text-muted-foreground">{ASSET_CLASS_LABELS[assetClass]}</dt><dd className="m-0"><Percent value={marketSensitivity[assetClass]} /></dd></div>
            ))}
          </dl>
        </Part>
      )}
      {signOf(parameters.rateChange) !== 0 && (
        <Part title="Kalau suku bunga berubah">
          <p className="m-0 text-muted-foreground">Obligasi dinilai ulang dari semua pembayaran yang tersisa. Dampaknya ke saham tidak dihitung. SBR, ST, pasar uang, dan kas dianggap tetap.</p>
        </Part>
      )}
      {signOf(parameters.incomeDropPercent) > 0 && (
        <Part title="Kalau pemasukan hilang">
          <p className="m-0 text-muted-foreground">Kekurangannya ditutup berurutan: dari sisa pemasukan, lalu dengan mengurangi investasi, baru dari dana darurat. Pengeluaranmu dianggap tetap.</p>
        </Part>
      )}
      <Part title="Tujuan">
        <p className="m-0 text-muted-foreground">Budget investasi bulanan mengisi tujuan sesuai prioritasnya, dengan hasil investasi {formatPercent(annualReturnPercent)} per tahun. Dana yang sudah terkumpul ikut turun bersama instrumennya.</p>
      </Part>
      <p className="m-0 border-t border-border pt-4 text-xs text-muted-foreground">Dihitung dari datamu per <DateTime value={calculatedAt} />. Asumsinya keputusan Iuno ({version}) dan belum ditinjau ahli keuangan. Tidak ada yang disimpan.</p>
    </aside>
  );
}

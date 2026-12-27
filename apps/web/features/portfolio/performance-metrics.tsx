import type { PortfolioPerformance } from "@iuno/contracts";
import { Figure } from "@/components/data/figure";
import { Money, Percent } from "@/components/data/values";
import { formatDate, signOf } from "@/lib/format";

function describeFall({ percent, peakDate, troughDate }: NonNullable<PortfolioPerformance["maxDrawdown"]>) {
  if (signOf(percent) === 0) return "Nilainya belum pernah turun dari puncaknya, di luar setoran dan penarikan.";
  return `Turun paling dalam dari puncak ke titik terendah sesudahnya: ${formatDate(peakDate)} sampai ${formatDate(troughDate)}.`;
}

/** Every figure with one sentence that says what it means, or why there is none yet. */
export function PerformanceMetrics({ performance }: { performance: PortfolioPerformance }) {
  const { period, returnPercent, gain, netDeposits, maxDrawdown, dailyVolatilityPercent, annualizedReturnPercent, annualizedVolatilityPercent } = performance;
  const coversYear = period === "1y" || period === "all";
  const opposite = signOf(returnPercent) * signOf(gain) < 0;
  const tooShort = "Muncul setelah uangmu bekerja satu tahun, karena sebelum itu angkanya menyesatkan.";
  return (
    <div className="grid gap-3">
      <dl aria-label="Ukuran kinerja" className="m-0 grid gap-x-8 gap-y-7 border-t border-border pt-6 xs:grid-cols-2 xl:grid-cols-4">
        <Figure term="Return" explains="return" note="Hasil investasi tanpa terpengaruh setoran dan penarikan."><Percent signed value={returnPercent} /></Figure>
        <Figure term="Untung/rugi" note="Perubahan nilai setelah setoran bersih dikeluarkan."><Money signed value={gain} /></Figure>
        <Figure term="Setoran bersih" explains="net-deposits" note="Uang yang masuk dikurangi yang ditarik pada periode ini."><Money value={netDeposits} /></Figure>
        <Figure term="Penurunan terdalam" explains="max-drawdown" note={maxDrawdown ? describeFall(maxDrawdown) : "Muncul setelah ada uang di portofolio."}><Percent value={maxDrawdown?.percent} /></Figure>
        <Figure term="Volatilitas harian" explains="volatility" note={dailyVolatilityPercent === null ? "Muncul setelah ada 20 hari kerja." : "Seberapa jauh hasil satu hari kerja biasanya bergeser dari rata-ratanya."}><Percent value={dailyVolatilityPercent} /></Figure>
        {coversYear && <>
          <Figure term="Return per tahun (CAGR)" explains="annualized-return" note={annualizedReturnPercent === null ? tooShort : "Return seolah tumbuh sama cepat setiap tahun."}><Percent signed value={annualizedReturnPercent} /></Figure>
          <Figure term="Volatilitas per tahun" explains="volatility" note={annualizedVolatilityPercent === null ? tooShort : "Volatilitas harian yang disetarakan ke satu tahun."}><Percent value={annualizedVolatilityPercent} /></Figure>
        </>}
      </dl>
      {opposite && <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">Return dan untung/rugimu berlawanan arah. Itu wajar: return menimbang setiap hari sama berat, sedangkan untung/rugi lebih ditentukan oleh hari-hari saat uangmu paling banyak.</p>}
    </div>
  );
}

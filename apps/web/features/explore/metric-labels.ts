import type { InstrumentMetric, MetricGap, MetricType } from "@iuno/contracts";
import type { TermId } from "@iuno/domain/glossary";
import { formatDate, formatMoney, formatNumber, formatPercent, formatPercentPoints } from "@/lib/format";
import { listNames } from "./labels";

export const METRIC_LABELS: Record<MetricType, { label: string; explains: TermId; note?: string }> = {
  return_1y: { label: "Return 1 tahun", explains: "return" },
  return_3y: { label: "Return 3 tahun", explains: "annualized-return", note: "Rata-rata per tahun" },
  return_5y: { label: "Return 5 tahun", explains: "annualized-return", note: "Rata-rata per tahun" },
  positive_months_3y: { label: "Bulan yang naik", explains: "positive-months", note: "Dari 36 bulan penuh terakhir" },
  excess_return_1y: { label: "Selisih dengan tolok ukur, 1 tahun", explains: "excess-return" },
  excess_return_3y: { label: "Selisih dengan tolok ukur, 3 tahun", explains: "excess-return", note: "Rata-rata per tahun" },
  volatility_1y: { label: "Naik turun harga, 1 tahun", explains: "volatility", note: "Volatilitas. Makin besar, makin bergejolak" },
  volatility_3y: { label: "Naik turun harga, 3 tahun", explains: "volatility", note: "Volatilitas per tahun" },
  max_drawdown_1y: { label: "Penurunan terdalam, 1 tahun", explains: "max-drawdown", note: "Dari puncak ke titik terendah sesudahnya" },
  max_drawdown_3y: { label: "Penurunan terdalam, 3 tahun", explains: "max-drawdown" },
  annual_cost: { label: "Pengelolaan per tahun", explains: "management-fee", note: "Sudah dipotong di dalam NAB" },
  trading_cost: { label: "Beli dan jual digabung", explains: "trading-cost" },
  yield_to_maturity: { label: "Yield to maturity", explains: "yield-to-maturity", note: "Hasil per tahun kalau disimpan sampai jatuh tempo, sebelum pajak" },
  current_yield: { label: "Kupon dibanding harga", explains: "current-yield", note: "Current yield, sebelum pajak" },
  duration: { label: "Durasi", explains: "duration", note: "Makin panjang, makin peka terhadap bunga" },
  rate_rise_effect: { label: "Kalau bunga naik 1%", explains: "rate-rise-effect", note: "Perkiraan perubahan nilainya" },
  price_to_earnings: { label: "Harga dibanding laba", explains: "price-to-earnings", note: "PER" },
  price_to_book: { label: "Harga dibanding nilai buku", explains: "price-to-book", note: "PBV" },
  return_on_equity: { label: "Laba dibanding modal", explains: "return-on-equity", note: "ROE" },
  debt_to_equity: { label: "Utang dibanding modal", explains: "debt-to-equity", note: "DER" },
  daily_traded_value: { label: "Nilai transaksi per hari", explains: "liquidity" },
};

const GAP_FACTS: Record<Extract<MetricGap, { code: "missing_facts" }>["facts"][number], string> = {
  fees: "biaya",
  annualPercent: "biaya pengelolaan",
  benchmark: "tolok ukur",
  couponRate: "kupon",
  couponsPerYear: "jadwal kupon",
  maturityDate: "jatuh tempo",
  faceValue: "pokok per unit",
};

/** Why there is no value, in a few words that fit a narrow column. */
export function describeGap(gap: MetricGap): string {
  switch (gap.code) {
    case "no_price": return "Belum ada harga";
    case "short_history": return `Harganya baru ada sejak ${formatDate(gap.firstPriceOn)}`;
    case "sparse_prices": return `Harganya terlalu jarang dicatat sejak ${formatDate(gap.neededFrom)}`;
    case "missing_facts": return `Belum diisi: ${listNames(gap.facts.map((fact) => GAP_FACTS[fact]))}`;
    case "unknown_benchmark": return "Tolok ukurnya belum ada di katalog";
    case "depends_on_amount": return "Tergantung nominal, karena ada biaya tetap atau minimum";
    case "matured": return "Sudah jatuh tempo";
    case "no_source": return "Iuno belum punya sumber datanya";
    case "not_calculable": return "Harga dan pokoknya tidak cocok. Periksa satuannya";
  }
}

/** "8,25% per tahun". Colors and signs are left to gains of your own; here they would look like a verdict. */
export function formatMetric({ value, unit }: Pick<Extract<InstrumentMetric, { status: "available" }>, "value" | "unit">): string {
  switch (unit) {
    case "percent": return formatPercent(value)!;
    case "percent_per_year": return `${formatPercent(value)} per tahun`;
    case "percentage_points": return formatPercentPoints(value, { signed: true })!;
    case "years": return `${formatNumber(value)} tahun`;
    case "times": return `${formatNumber(value)} kali`;
    case "idr": return formatMoney(value)!;
  }
}

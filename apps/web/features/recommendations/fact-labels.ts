import type { MetricType, RecommendationFact, RecommendationFactType } from "@iuno/contracts";
import { describeMonths } from "@/features/explore/labels";
import { formatMetric, METRIC_LABELS } from "@/features/explore/metric-labels";
import { formatMoney, formatNumber } from "@/lib/format";

/** `how` is the formula in words, or null for something that is not calculated. `source` is where it comes from when no price is behind it. */
type FactText = { label: string; how: string | null; source: string };

const REQUEST = "Isianmu di permintaan ini";
const FINANCES = "Kondisi keuanganmu";
const LIMITS = "Batas di pengaturanmu";
const CALCULATED = "Hitungan Iuno";
const CATALOG = "Data instrumen di katalog";

const RETURN = "(Harga akhir ÷ harga awal)^(365,2425 ÷ jumlah hari) − 1. Dividen belum termasuk.";
const EXCESS_RETURN = "Return instrumen ini − return tolok ukurnya pada hari yang sama.";
const VOLATILITY = "Simpangan baku perubahan harga mingguan × √52.";
const DRAWDOWN = "Nilai terkecil dari harga ÷ puncak sebelumnya − 1.";

const METRICS: Record<MetricType, string> = {
  return_1y: RETURN,
  return_3y: RETURN,
  return_5y: RETURN,
  positive_months_3y: "Jumlah bulan yang harganya naik ÷ 36 bulan penuh terakhir.",
  excess_return_1y: EXCESS_RETURN,
  excess_return_3y: EXCESS_RETURN,
  volatility_1y: VOLATILITY,
  volatility_3y: VOLATILITY,
  max_drawdown_1y: DRAWDOWN,
  max_drawdown_3y: DRAWDOWN,
  annual_cost: "Biaya pengelolaan per tahun, seperti tercatat di katalog.",
  trading_cost: "Persentase biaya beli + biaya jual.",
  yield_to_maturity: "Bunga yang membuat nilai sekarang semua pembayaran sama dengan harga obligasinya.",
  current_yield: "Kupon setahun ÷ harga.",
  duration: "Rata-rata waktu pembayaran, ditimbang menurut nilai sekarangnya.",
  rate_rise_effect: "Perubahan nilai kalau yield-nya naik 1 poin persentase, dihitung ulang penuh.",
  price_to_earnings: "Harga ÷ laba per saham.",
  price_to_book: "Harga ÷ nilai buku per saham.",
  return_on_equity: "Laba bersih ÷ modal.",
  debt_to_equity: "Utang ÷ modal.",
  daily_traded_value: "Rata-rata nilai transaksi per hari.",
};

const metrics = Object.fromEntries((Object.keys(METRICS) as MetricType[]).map((type) => [type, { label: METRIC_LABELS[type].label, how: METRICS[type], source: CATALOG }])) as Record<MetricType, FactText>;

export const FACTS: Record<RecommendationFactType, FactText> = {
  ...metrics,
  unit_price: { label: "Harga per unit", how: null, source: CATALOG },
  score: { label: "Skor", how: "Rata-rata tertimbang dari enam komponen skor, 0 sampai 100. Rinciannya ada di bagian kandidat.", source: CALCULATED },

  requested_amount: { label: "Nominal yang kamu ajukan", how: null, source: REQUEST },
  confirmed_free_cash: { label: "Kas bebas yang kamu konfirmasi", how: null, source: REQUEST },
  committed_purchases: { label: "Pembelian lain yang direncanakan", how: null, source: REQUEST },
  liquidity_need: { label: "Kebutuhan dalam waktu dekat", how: null, source: FINANCES },
  cash_buffer: { label: "Cadangan kas", how: null, source: LIMITS },
  monthly_expenses: { label: "Pengeluaran per bulan", how: null, source: FINANCES },
  monthly_contribution: { label: "Tambahan investasi per bulan", how: null, source: FINANCES },
  emergency_fund_current: { label: "Dana darurat sekarang", how: null, source: FINANCES },
  emergency_fund_target: { label: "Target dana darurat", how: null, source: FINANCES },
  largest_accepted_loss: { label: "Penurunan setahun yang bisa kamu terima", how: null, source: "Jawabanmu di kuesioner risiko" },

  available_cash: { label: "Uang yang bebas dipakai", how: "Yang lebih kecil antara nominal yang diajukan dan (kas bebas − kebutuhan dekat), lalu − pembelian lain − cadangan kas.", source: CALCULATED },
  emergency_fund_floor: { label: "Dana darurat paling sedikit", how: "Pengeluaran per bulan × jumlah bulan minimal.", source: CALCULATED },
  asset_class_share: { label: "Porsi sekarang", how: "Nilai kelas aset ini ÷ nilai seluruh portofolio.", source: CALCULATED },
  asset_class_target: { label: "Target porsi", how: "Target alokasi tujuanmu. Selama dana darurat belum penuh, seluruhnya pasar uang.", source: CALCULATED },
  purchase_amount: { label: "Nominal pembelian", how: "Bagian uang yang paling mendekatkan portofolio ke target tanpa melewati batasmu.", source: CALCULATED },
  remaining_cash: { label: "Sisa uang", how: "Uang yang bisa diinvestasikan − nominal, biaya, dan cadangan harga semua pembelian.", source: CALCULATED },
  saving_required: { label: "Uang yang harus tersedia", how: "Pembelian terkecil yang memenuhi syarat, termasuk biaya dan cadangan harga; atau dana darurat paling sedikit kalau itu belum ada.", source: CALCULATED },
  saving_missing: { label: "Uang yang masih kurang", how: "Uang yang harus tersedia − uang yang sudah ada.", source: CALCULATED },
  saving_months: { label: "Perkiraan waktu menabung", how: "Uang yang masih kurang ÷ tambahan per bulan, dibulatkan ke atas.", source: CALCULATED },
  held_class_share: { label: "Porsi kelas aset", how: "Nilai kelas aset ini ÷ nilai seluruh portofolio.", source: CALCULATED },
  held_class_share_limit: { label: "Batas porsi kelas aset", how: null, source: LIMITS },
  held_issuer_share: { label: "Porsi penerbit", how: "Nilai semua kepemilikan dari penerbit ini ÷ nilai seluruh portofolio.", source: CALCULATED },
  held_issuer_share_limit: { label: "Batas porsi penerbit", how: null, source: LIMITS },
  held_risk_level: { label: "Tingkat risiko", how: null, source: CATALOG },
  held_risk_level_limit: { label: "Batas tingkat risiko", how: "Yang lebih rendah antara profil risikomu dan isianmu di permintaan ini.", source: CALCULATED },
};

export function formatFact({ value, unit }: Pick<RecommendationFact, "value" | "unit">): string {
  switch (unit) {
    case null: return `${formatNumber(value)} dari 100`;
    case "level": return `${value} dari 7`;
    case "months": return describeMonths(Number(value));
    // A price per unit has more decimals than an amount, and rounding it would hide what was used.
    case "idr": return formatMoney(value, { fractionDigits: 8 })!;
    default: return formatMetric({ value, unit });
  }
}

import type { CandidateKind, ScoreComponent, ScoreGap, ScoreMeasure } from "@iuno/contracts";
import { METRIC_UNITS, type MetricType } from "@iuno/domain/metrics";
import { PERSONAL_MEASURES, type PersonalMeasure } from "@iuno/domain/scoring";
import { formatMetric, METRIC_LABELS } from "@/features/explore/metric-labels";
import { formatNumber, formatPercent } from "@/lib/format";

export const KIND_LABELS: Record<CandidateKind, string> = {
  cash: "kas",
  money_market_fund: "reksa dana pasar uang",
  bond_fund: "reksa dana obligasi",
  equity_fund: "reksa dana saham",
  equity: "saham",
  corporate_bond: "obligasi korporasi",
  retail_government_bond: "SBN ritel",
  tradable_government_bond: "obligasi negara di pasar sekunder",
};

export const COMPONENTS: Record<ScoreComponent, { label: string; about: string }> = {
  goalFit: { label: "Kecocokan dengan tujuan", about: "Target alokasi dan tanggal uangnya dibutuhkan" },
  riskFit: { label: "Kecocokan dengan batas risiko", about: "Jarak dari batasmu dan besar naik turunnya" },
  liquidityFit: { label: "Kemudahan dicairkan", about: "Seberapa cepat uangnya bisa kembali" },
  diversificationBenefit: { label: "Manfaat penyebaran", about: "Seberapa sedikit kamu sudah memilikinya" },
  quality: { label: "Kualitas", about: "Menurut data jenis instrumen itu" },
  costEfficiency: { label: "Biaya", about: "Makin murah makin tinggi" },
};

const PERSONAL_LABELS: Record<PersonalMeasure, string> = {
  class_need: "Target kelas aset yang belum terpenuhi",
  horizon_headroom: "Waktu yang tersedia dibanding jangka waktu minimal",
  maturity_gap: "Jarak jatuh tempo dari tanggal kebutuhan",
  risk_margin: "Jarak dari batas risikomu",
  days_to_cash: "Waktu sampai uang kembali",
  instrument_share: "Porsi instrumen ini sekarang",
  issuer_share: "Porsi penerbitnya sekarang",
  category_share: "Porsi kategori yang sama sekarang",
  round_trip_cost: "Biaya beli dan jual untuk nominal ini",
};

const isPersonal = (measure: ScoreMeasure): measure is PersonalMeasure => measure in PERSONAL_MEASURES;

export const labelOf = (measure: ScoreMeasure) => isPersonal(measure) ? PERSONAL_LABELS[measure] : METRIC_LABELS[measure].label;

const PERSONAL_UNITS: Record<(typeof PERSONAL_MEASURES)[PersonalMeasure], (value: string) => string> = {
  percent: (value) => formatPercent(value)!,
  months: (value) => `${formatNumber(value)} bulan`,
  levels: (value) => `${formatNumber(value)} tingkat`,
  days: (value) => `${formatNumber(value)} hari`,
};

export const formatMeasure = (measure: ScoreMeasure, value: string) =>
  isPersonal(measure) ? PERSONAL_UNITS[PERSONAL_MEASURES[measure]](value) : formatMetric({ value, unit: METRIC_UNITS[measure satisfies MetricType] });

/** Why a measure gave no points. The dates and names behind it are on the instrument's own page. */
export const SCORE_GAPS: Record<ScoreGap, string> = {
  no_price: "Belum ada harga",
  short_history: "Riwayat harganya terlalu pendek",
  sparse_prices: "Harganya terlalu jarang dicatat",
  missing_facts: "Data instrumennya belum diisi",
  unknown_benchmark: "Tolok ukurnya belum ada di katalog",
  depends_on_amount: "Tergantung nominal",
  matured: "Sudah jatuh tempo",
  no_source: "Iuno belum punya sumber datanya",
  not_calculable: "Harga dan pokoknya tidak cocok",
  no_target: "Belum ada target alokasi",
  not_calculated: "Belum dihitung",
};

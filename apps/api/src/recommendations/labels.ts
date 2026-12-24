import type { AssetClass, InstrumentFact } from "@iuno/contracts";
import type { PlanConstraint } from "@iuno/domain/allocation";
import type { CandidateKind, EligibilityCode, EligibilityReason } from "@iuno/domain/eligibility";
import type { ConfidenceReason } from "@iuno/domain/recommendation";
import type { ScoreComponent } from "@iuno/domain/scoring";

import { jakartaDateOf } from "../jakarta-time.js";
import { describeDay, describeNumber, describePrice, listInWords } from "../wording.js";

export const ASSET_CLASS_NAMES: Record<AssetClass, string> = {
  cash: "Kas",
  money_market_fund: "Reksa dana pasar uang",
  bond_fund: "Reksa dana obligasi",
  equity_fund: "Reksa dana saham",
  government_bond: "Obligasi negara",
  corporate_bond: "Obligasi korporasi",
  equity: "Saham",
};

export const KIND_NAMES: Record<CandidateKind, string> = {
  cash: "kas",
  money_market_fund: "reksa dana pasar uang",
  bond_fund: "reksa dana obligasi",
  equity_fund: "reksa dana saham",
  equity: "saham",
  corporate_bond: "obligasi korporasi",
  retail_government_bond: "SBN ritel",
  tradable_government_bond: "obligasi negara di pasar sekunder",
};

/** What can go wrong with anything of this kind. */
export const KIND_RISKS: Record<CandidateKind, string> = {
  cash: "Nilai uang yang disimpan bisa tergerus inflasi.",
  money_market_fund: "Reksa dana pasar uang jarang turun, tetapi nilainya tidak dijamin dan hasilnya bisa di bawah inflasi.",
  bond_fund: "Reksa dana obligasi bisa turun saat suku bunga naik atau saat penerbit obligasinya gagal bayar.",
  equity_fund: "Reksa dana saham bisa turun tajam dan butuh waktu bertahun-tahun untuk pulih.",
  equity: "Saham satu perusahaan bisa kehilangan sebagian besar nilainya, dan dividennya tidak pasti.",
  corporate_bond: "Penerbit obligasi bisa gagal membayar kupon atau pokoknya.",
  retail_government_bond: "SBN ritel dijamin negara, tetapi harganya bisa turun kalau dijual sebelum jatuh tempo.",
  tradable_government_bond: "Harga obligasi negara turun saat suku bunga naik.",
};

export const COMPONENT_NAMES: Record<ScoreComponent, string> = {
  goalFit: "kecocokan dengan tujuan",
  riskFit: "kecocokan dengan batas risikomu",
  liquidityFit: "kemudahan dicairkan",
  diversificationBenefit: "manfaat penyebaran",
  quality: "kualitas",
  costEfficiency: "biaya",
};

/** Completes "Nominalnya tidak lebih besar karena …". */
export const CONSTRAINT_REASONS: Record<PlanConstraint, string> = {
  cash: "uangnya sudah terpakai semua",
  lot_size: "sisa uangnya kurang dari satu lot",
  minimum_purchase: "sisa uangnya di bawah minimum pembelian",
  asset_class_exposure: "porsi kelas asetnya akan melewati batasmu",
  issuer_exposure: "porsi penerbitnya akan melewati batasmu",
  target_reached: "porsinya sudah mendekati targetmu",
  no_target: "kelas asetnya tidak ada di targetmu",
  purchase_count: "satu rekomendasi berisi paling banyak 3 pembelian",
};

export const CONFIDENCE_TEXTS: Record<ConfidenceReason, string> = {
  complete: "Semua data yang dibutuhkan tersedia dan masih berlaku.",
  score_incomplete: "Sebagian data untuk menilai instrumennya tidak ada.",
  price_flagged: "Ada harga yang berubah tidak biasa. Cocokkan dulu dengan sumber lain.",
  candidates_unjudged: "Ada kandidat yang belum bisa dinilai, jadi mungkin ada pilihan yang lebih cocok.",
  holdings_without_price: "Sebagian kepemilikanmu tidak punya harga terbaru, jadi porsinya perkiraan.",
  cash_incomplete: "Catatan setoranmu belum lengkap, jadi porsi portofoliomu bisa meleset.",
  baseline_old: "Kondisi keuanganmu terakhir diperbarui lebih dari 12 bulan lalu.",
};

const FACT_NAMES: Record<InstrumentFact, string> = {
  minimumOrder: "minimum pembelian",
  lotSize: "kelipatan unit",
  fees: "biaya",
  riskLevel: "tingkat risiko",
  horizonMonthsMinimum: "jangka waktu",
  liquidity: "likuiditas",
  category: "kategori",
  benchmark: "tolok ukur",
  couponRate: "kupon",
  couponsPerYear: "jadwal kupon",
  faceValue: "pokok per unit",
  maturityDate: "jatuh tempo",
  rating: "rating",
};

const GOAL_STATUS_NAMES: Record<string, string> = { paused: "dijeda", completed: "sudah selesai", archived: "diarsipkan" };

/** Percent with every digit that is stored. */
export const describePercent = (percent: string) => `${describeNumber(percent)}%`;

const REJECTIONS: Record<EligibilityCode, (actual: string, limit: string) => string> = {
  goal_not_active: (actual) => `Tujuannya ${GOAL_STATUS_NAMES[actual] ?? "tidak aktif"}.`,
  emergency_fund_below_floor: (actual, limit) => `Dana daruratmu ${describePrice(actual)}, di bawah batas paling sedikit ${describePrice(limit)}.`,
  emergency_fund_below_target: (actual, limit) => `Dana daruratmu ${describePrice(actual)}, belum mencapai target ${describePrice(limit)}. Sampai penuh, hanya reksa dana pasar uang yang boleh dibeli.`,
  no_investable_cash: (actual, limit) => `Uang yang tersedia ${describePrice(actual)}, sedangkan ${describePrice(limit)} sudah disisihkan.`,
  instrument_not_active: () => "Instrumen ini sudah tidak diperdagangkan.",
  currency_not_supported: (actual) => `Mata uangnya ${actual}. Iuno baru mendukung Rupiah.`,
  kind_not_enabled: (actual) => `Iuno belum merekomendasikan ${KIND_NAMES[actual as CandidateKind] ?? "jenis ini"}.`,
  excluded_instrument: () => "Kamu mengecualikan instrumen ini.",
  excluded_issuer: (actual) => `Kamu mengecualikan penerbit ${actual}.`,
  issuer_unknown: () => "Penerbitnya belum diisi.",
  metadata_unverified: () => "Data produknya belum pernah diperiksa.",
  metadata_incomplete: (actual) => `Data produknya kurang: ${listInWords(actual.split(",").map((fact) => FACT_NAMES[fact as InstrumentFact] ?? fact))}.`,
  no_price: () => "Harganya belum ada.",
  price_stale: (actual, limit) => `Harganya sudah berumur ${actual} hari, lebih dari batas ${limit} hari.`,
  price_from_future: (actual) => `Tanggal harganya ${describeDay(jakartaDateOf(new Date(actual)))}, setelah waktu pemeriksaan.`,
  risk_above_limit: (actual, limit) => `Tingkat risikonya ${actual}, di atas batasmu ${limit}.`,
  budget_drift: () => "Setoranmu belakangan ini melebihi rencana. Konfirmasi dulu kondisi keuanganmu.",
  risk_drift: (actual, limit) => `Tingkat risikonya ${actual}. Sampai profil risikomu dinilai ulang, paling tinggi ${limit}.`,
  knowledge_too_low: (actual, limit) => `Skor pengetahuan investasimu ${actual}, sedangkan jenis ini butuh ${limit}.`,
  horizon_too_short: (actual, limit) => `Uangmu dibutuhkan dalam ${actual} bulan, sedangkan produk ini untuk paling sedikit ${limit} bulan.`,
  not_liquid_in_time: (actual, limit) => `Uangnya baru kembali ${describeDay(actual)}, setelah dibutuhkan pada ${describeDay(limit)}.`,
  matured: (actual) => `Sudah jatuh tempo pada ${describeDay(actual)}.`,
  below_minimum_purchase: (actual, limit) => `Uang yang bisa dipakai ${describePrice(actual)}, sedangkan pembelian terkecilnya ${describePrice(limit)} termasuk biaya.`,
  asset_class_exposure: (actual, limit) => `Porsi kelas asetnya akan menjadi ${describePercent(actual)}, di atas batasmu ${describePercent(limit)}.`,
  issuer_exposure: (actual, limit) => `Porsi penerbitnya akan menjadi ${describePercent(actual)}, di atas batasmu ${describePercent(limit)}.`,
};

/** Why a candidate was ruled out, with the value that was found and its limit. */
export const describeRejection = ({ code, actual, limit }: EligibilityReason): string => REJECTIONS[code](actual, limit ?? "");

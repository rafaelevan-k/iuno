import type { AssistantDataKind, MetricType, RiskAssessment } from "@iuno/contracts";

/** Names that a sentence can use. Each says what its number measures. */
export const METRIC_NAMES: Record<MetricType, string> = {
  return_1y: "Return 1 tahun",
  return_3y: "Return 3 tahun, rata-rata per tahun",
  return_5y: "Return 5 tahun, rata-rata per tahun",
  positive_months_3y: "Bulan yang naik dalam 3 tahun",
  excess_return_1y: "Selisih return dengan tolok ukur, 1 tahun",
  excess_return_3y: "Selisih return dengan tolok ukur, 3 tahun, rata-rata per tahun",
  volatility_1y: "Volatilitas 1 tahun",
  volatility_3y: "Volatilitas 3 tahun",
  max_drawdown_1y: "Penurunan terdalam 1 tahun",
  max_drawdown_3y: "Penurunan terdalam 3 tahun",
  annual_cost: "Biaya pengelolaan per tahun",
  trading_cost: "Biaya beli dan jual digabung",
  yield_to_maturity: "Yield to maturity, sebelum pajak",
  current_yield: "Kupon dibanding harga, sebelum pajak",
  duration: "Durasi",
  rate_rise_effect: "Perkiraan perubahan nilai kalau suku bunga naik 1%",
  price_to_earnings: "Harga dibanding laba",
  price_to_book: "Harga dibanding nilai buku",
  return_on_equity: "Laba dibanding modal perusahaan",
  debt_to_equity: "Utang dibanding modal perusahaan",
  daily_traded_value: "Nilai transaksi per hari",
};

/** These go up or down, so that a sentence has to say which. */
export const isChangeMetric = (type: MetricType) => /^(?:return_\dy|excess_return_|max_drawdown_|rate_rise_effect)/.test(type);

export const RISK_SCORE_NAMES: Record<keyof RiskAssessment["scores"], string> = {
  capacity: "Skor kemampuan finansial",
  willingness: "Skor kemauan mengambil risiko",
  lossTolerance: "Skor toleransi rugi",
  knowledge: "Skor pengetahuan investasi",
  horizon: "Skor jangka waktu",
};

export const NOT_SHARED_TEXTS: Record<AssistantDataKind, string> = {
  portfolio: "Portofoliomu tidak ikut dipakai, karena kamu mematikannya untuk pertanyaan ini.",
  goals: "Tujuanmu tidak ikut dipakai, karena kamu mematikannya untuk pertanyaan ini.",
  finances: "Kondisi keuanganmu tidak ikut dipakai, karena kamu mematikannya untuk pertanyaan ini.",
  risk_profile: "Profil risikomu tidak ikut dipakai, karena kamu mematikannya untuk pertanyaan ini.",
  journal: "Jurnalmu tidak ikut dipakai, karena kamu tidak menyalakannya untuk pertanyaan ini.",
};

export const NOTHING_RECORDED_TEXTS: Record<AssistantDataKind, string> = {
  portfolio: "Belum ada transaksi yang dicatat.",
  goals: "Belum ada tujuan yang aktif.",
  finances: "Kondisi keuanganmu belum diisi.",
  risk_profile: "Profil risikomu belum dinilai.",
  journal: "Belum ada catatan jurnal yang membahas ini.",
};

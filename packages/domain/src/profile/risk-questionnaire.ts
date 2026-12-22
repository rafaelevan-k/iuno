export const RISK_DIMENSIONS = [
  "capacity",
  "willingness",
  "lossTolerance",
  "knowledge",
  "horizon",
] as const;

export type RiskDimension = (typeof RISK_DIMENSIONS)[number];

export type RiskQuestion = {
  id: string;
  dimension: RiskDimension;
  /** Share of this question within its dimension. */
  weight: number;
  prompt: string;
  options: readonly {
    id: string;
    label: string;
    /** 0 for the least and 100 for the most room for risk. */
    points: number;
    /** The loss that the option accepts, for examples in Rupiah. */
    lossPercent?: number;
  }[];
};

export type RiskQuestionnaire = {
  version: string;
  questions: readonly RiskQuestion[];
};

/**
 * Give it a new version with any change that can affect a score, because
 * earlier results are only comparable within one version. The weights and
 * points are explained in `docs/risk-profile.md`.
 */
export const RISK_QUESTIONNAIRE: RiskQuestionnaire = {
  version: "2026-12",
  questions: [
    {
      id: "income_stability",
      dimension: "capacity",
      weight: 2,
      prompt: "Seberapa stabil pemasukanmu?",
      options: [
        { id: "none", label: "Belum ada pemasukan rutin", points: 0 },
        { id: "irregular", label: "Ada, tetapi jumlah dan waktunya sering berubah", points: 30 },
        { id: "mostly_stable", label: "Cukup stabil, sesekali berubah", points: 70 },
        { id: "stable", label: "Stabil setiap bulan", points: 100 },
      ],
    },
    {
      id: "emergency_cover",
      dimension: "capacity",
      weight: 3,
      prompt: "Kalau pemasukanmu berhenti hari ini, berapa lama tabungan di luar investasi bisa menutup kebutuhanmu?",
      options: [
        { id: "under_1_month", label: "Kurang dari 1 bulan", points: 0 },
        { id: "1_to_3_months", label: "1 sampai 3 bulan", points: 30 },
        { id: "3_to_6_months", label: "3 sampai 6 bulan", points: 70 },
        { id: "over_6_months", label: "Lebih dari 6 bulan", points: 100 },
      ],
    },
    {
      id: "debt_burden",
      dimension: "capacity",
      weight: 2,
      prompt: "Berapa bagian pemasukan bulananmu yang dipakai untuk membayar utang atau cicilan?",
      options: [
        { id: "over_35_percent", label: "Lebih dari 35%", points: 0 },
        { id: "15_to_35_percent", label: "15% sampai 35%", points: 35 },
        { id: "under_15_percent", label: "Kurang dari 15%", points: 75 },
        { id: "no_debt", label: "Tidak ada", points: 100 },
      ],
    },
    {
      id: "loss_impact",
      dimension: "capacity",
      weight: 3,
      prompt: "Kalau separuh dana investasi ini hilang, apa dampaknya pada hidupmu sehari-hari?",
      options: [
        { id: "essentials", label: "Kebutuhan pokok terganggu", points: 0 },
        { id: "major_plans", label: "Rencana penting harus ditunda", points: 30 },
        { id: "minor_plans", label: "Hanya keinginan kecil yang tertunda", points: 75 },
        { id: "none", label: "Hampir tidak terasa", points: 100 },
      ],
    },
    {
      id: "main_goal",
      dimension: "willingness",
      weight: 1,
      prompt: "Apa yang paling kamu utamakan dari investasi ini?",
      options: [
        { id: "preserve", label: "Nilainya tidak turun", points: 0 },
        { id: "steady", label: "Hasil kecil yang relatif stabil", points: 30 },
        { id: "growth", label: "Pertumbuhan, walau nilainya naik turun", points: 70 },
        { id: "maximum", label: "Pertumbuhan setinggi mungkin, walau bisa rugi besar", points: 100 },
      ],
    },
    {
      id: "outcome_range",
      dimension: "willingness",
      weight: 2,
      prompt: "Rp1.000.000 diinvestasikan selama setahun. Kemungkinan hasil mana yang kamu pilih?",
      options: [
        { id: "narrow", label: "Antara Rp1.000.000 dan Rp1.050.000", points: 0 },
        { id: "moderate", label: "Antara Rp950.000 dan Rp1.100.000", points: 30 },
        { id: "wide", label: "Antara Rp850.000 dan Rp1.200.000", points: 65 },
        { id: "very_wide", label: "Antara Rp650.000 dan Rp1.400.000", points: 100 },
      ],
    },
    {
      id: "fluctuation_comfort",
      dimension: "willingness",
      weight: 1,
      prompt: "Bagaimana perasaanmu saat nilai investasi naik turun setiap hari?",
      options: [
        { id: "very_uneasy", label: "Sangat tidak tenang", points: 0 },
        { id: "uneasy", label: "Kurang nyaman, tetapi bisa menahan diri", points: 35 },
        { id: "calm", label: "Biasa saja", points: 75 },
        { id: "unbothered", label: "Tidak terganggu sama sekali", points: 100 },
      ],
    },
    {
      id: "largest_loss",
      dimension: "lossTolerance",
      weight: 1,
      prompt: "Penurunan terbesar dalam setahun yang masih bisa kamu terima?",
      options: [
        { id: "2_percent", label: "Sekitar 2%", points: 0, lossPercent: 2 },
        { id: "10_percent", label: "Sekitar 10%", points: 35, lossPercent: 10 },
        { id: "20_percent", label: "Sekitar 20%", points: 70, lossPercent: 20 },
        { id: "40_percent", label: "Sekitar 40%", points: 100, lossPercent: 40 },
      ],
    },
    {
      id: "loss_reaction",
      dimension: "lossTolerance",
      weight: 1,
      prompt: "Investasimu turun 20% dalam sebulan karena pasar melemah. Apa yang paling mungkin kamu lakukan?",
      options: [
        { id: "sell_all", label: "Menjual semuanya", points: 0 },
        { id: "sell_some", label: "Menjual sebagian", points: 35 },
        { id: "hold", label: "Menahan dan meninjau alasan awalnya", points: 80 },
        { id: "keep_plan", label: "Tetap menambah sesuai rencana rutin", points: 100 },
      ],
    },
    {
      id: "experience",
      dimension: "knowledge",
      weight: 1,
      prompt: "Produk mana yang pernah kamu miliki setidaknya 6 bulan?",
      options: [
        { id: "none", label: "Belum pernah berinvestasi", points: 0 },
        { id: "low_risk", label: "Deposito, emas, atau reksa dana pasar uang", points: 35 },
        { id: "bonds", label: "Reksa dana obligasi atau obligasi negara", points: 65 },
        { id: "equity", label: "Saham atau reksa dana saham", points: 100 },
      ],
    },
    {
      id: "bond_prices",
      dimension: "knowledge",
      weight: 1,
      prompt: "Kalau suku bunga naik, apa yang umumnya terjadi pada harga obligasi yang sudah beredar?",
      options: [
        { id: "rise", label: "Naik", points: 0 },
        { id: "fall", label: "Turun", points: 100 },
        { id: "unchanged", label: "Tidak berubah", points: 0 },
        { id: "unsure", label: "Saya belum tahu", points: 0 },
      ],
    },
    {
      id: "diversification",
      dimension: "knowledge",
      weight: 1,
      prompt: "Mana yang biasanya lebih kecil risikonya?",
      options: [
        { id: "single_stock", label: "Saham satu perusahaan", points: 0 },
        { id: "equity_fund", label: "Reksa dana berisi saham banyak perusahaan", points: 100 },
        { id: "equal", label: "Keduanya sama", points: 0 },
        { id: "unsure", label: "Saya belum tahu", points: 0 },
      ],
    },
    {
      id: "time_until_use",
      dimension: "horizon",
      weight: 2,
      prompt: "Kapan sebagian besar dana ini akan kamu pakai?",
      options: [
        { id: "under_1_year", label: "Kurang dari 1 tahun", points: 0 },
        { id: "1_to_3_years", label: "1 sampai 3 tahun", points: 30 },
        { id: "3_to_5_years", label: "3 sampai 5 tahun", points: 65 },
        { id: "over_5_years", label: "Lebih dari 5 tahun", points: 100 },
      ],
    },
    {
      id: "early_withdrawal",
      dimension: "horizon",
      weight: 1,
      prompt: "Seberapa mungkin kamu harus mencairkannya lebih awal?",
      options: [
        { id: "very_likely", label: "Sangat mungkin", points: 0 },
        { id: "possible", label: "Mungkin", points: 35 },
        { id: "unlikely", label: "Kecil kemungkinannya", points: 75 },
        { id: "very_unlikely", label: "Hampir tidak mungkin", points: 100 },
      ],
    },
  ],
};

export const dashboardSnapshot = {
  user: { name: "Rafael", initials: "RK" },
  dataAsOf: "03 Agu 2026 · 18.10 WIB",
  portfolio: {
    value: 2_847_500,
    change: 38_420,
    changePercent: 1.37,
    invested: 2_620_000,
    gain: 227_500,
  },
  allocation: [
    { label: "Pasar uang", value: 54, amount: 1_537_650, color: "#f7faff" },
    { label: "Obligasi", value: 29, amount: 825_775, color: "#4b8dff" },
    { label: "Kas tujuan", value: 17, amount: 484_075, color: "#183562" },
  ],
  contribution: {
    current: 200_000,
    target: 200_000,
    streak: 5,
  },
  goal: {
    name: "Dana jangka panjang",
    current: 2_847_500,
    target: 10_000_000,
    date: "Des 2028",
    progress: 28.5,
  },
};

export const recommendation = {
  action: "ACCUMULATE_CASH",
  label: "Kumpulkan kas",
  confidence: "Sedang",
  title: "Belum perlu memaksa beli.",
  summary:
    "Kontribusi Rp200.000 belum cukup melewati minimum lot dan buffer biaya. Simpan di bucket likuid sambil menjaga alokasi tetap dekat target.",
  available: 200_000,
  minimumGap: 240_000,
  facts: ["Budget terverifikasi", "Dana darurat aman", "Data EOD valid"],
  reviewDate: "10 Agu 2026",
};

export const holdings = [
  { name: "Sucorinvest Money Market Fund", code: "SMMF", class: "Pasar uang", value: 1_537_650, change: 0.42 },
  { name: "ABF Indonesia Bond Index Fund", code: "ABF", class: "Obligasi", value: 825_775, change: -0.18 },
  { name: "Kas tujuan", code: "CASH", class: "Likuid", value: 484_075, change: 0 },
];

export function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

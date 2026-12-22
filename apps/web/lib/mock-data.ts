export const dashboardSnapshot = {
  user: { name: "Rafael", initials: "RK" },
  dataAsOf: "03 Agu 2026 · 18.10 WIB",
  portfolio: {
    value: "2847500",
    change: "38420",
    changePercent: "1.37",
    invested: "2620000",
    gain: "227500",
  },
  allocation: [
    { label: "Pasar uang", value: "54", amount: "1537650", color: "#f7faff" },
    { label: "Obligasi", value: "29", amount: "825775", color: "#4b8dff" },
    { label: "Kas tujuan", value: "17", amount: "484075", color: "#183562" },
  ],
  contribution: {
    current: "200000",
    target: "200000",
    streak: 5,
  },
  goal: {
    name: "Dana jangka panjang",
    current: "2847500",
    target: "10000000",
    date: "Des 2028",
    progress: "28.5",
  },
};

export const recommendation = {
  action: "ACCUMULATE_CASH",
  label: "Kumpulkan kas",
  confidence: "Sedang",
  title: "Belum perlu memaksa beli.",
  summary:
    "Kontribusi Rp200.000 belum cukup melewati minimum lot dan buffer biaya. Simpan di bucket likuid sambil menjaga alokasi tetap dekat target.",
  available: "200000",
  minimumGap: "240000",
  facts: ["Budget terverifikasi", "Dana darurat aman", "Data EOD valid"],
  reviewDate: "10 Agu 2026",
};

export const holdings = [
  { name: "Sucorinvest Money Market Fund", code: "SMMF", class: "Pasar uang", value: "1537650", change: "0.42" },
  { name: "ABF Indonesia Bond Index Fund", code: "ABF", class: "Obligasi", value: "825775", change: "-0.18" },
  { name: "Kas tujuan", code: "CASH", class: "Likuid", value: "484075", change: "0" },
];

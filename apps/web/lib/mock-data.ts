/** Examples for the parts of the dashboard that have no API yet. The page labels each of them. */
export const dashboardSnapshot = {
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

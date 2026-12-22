import type { RiskDimension } from "@iuno/contracts";

type DimensionText = { label: string; meaning: string; intro: string };

/** `docs/risk-profile.md` explains how each of them is scored. */
export const DIMENSIONS: Record<RiskDimension, DimensionText> = {
  capacity: {
    label: "Kemampuan finansial",
    meaning: "Seberapa besar kerugian yang sanggup ditanggung keuanganmu.",
    intro: "Jawab sesuai keadaanmu sekarang, bukan yang kamu harapkan nanti.",
  },
  willingness: {
    label: "Kemauan",
    meaning: "Seberapa besar naik turun yang kamu terima demi peluang hasil lebih tinggi.",
    intro: "Tidak ada jawaban yang benar atau salah. Pilih yang paling mirip denganmu.",
  },
  lossTolerance: {
    label: "Toleransi rugi",
    meaning: "Bagaimana kamu menghadapi kerugian yang benar-benar terjadi.",
    intro: "Bayangkan kerugiannya terjadi pada uangmu sendiri.",
  },
  knowledge: {
    label: "Pengetahuan",
    meaning: "Pengalaman dan pemahamanmu tentang produk investasi.",
    intro: "Kalau belum tahu, pilih saja jawaban itu. Hasilnya tidak mengubah batas risikomu.",
  },
  horizon: {
    label: "Jangka waktu",
    meaning: "Berapa lama dana ini bisa dibiarkan sebelum kamu butuhkan.",
    intro: "Pikirkan dana yang akan kamu investasikan, bukan dana daruratmu.",
  },
};

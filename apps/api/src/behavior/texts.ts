import type { BehaviorSignalType } from "@iuno/contracts";
import { AGGRESSIVE_RISK_LEVEL, BEHAVIOR_RULES, CONSIDERATION_PAUSE_HOURS, type BehaviorEvidence, type BehaviorEvidenceKind } from "@iuno/domain/behavior";

/** What was found, without what the user left out. */
type Found = Readonly<{ evidence: readonly BehaviorEvidence[]; considered: number }>;

const { fomo, loss_aversion: losses, recency_bias: recency } = BEHAVIOR_RULES;
const inMonths = (days: number) => `${Math.round(days / 30)} bulan`;
const count = ({ evidence }: Found, kind: BehaviorEvidenceKind) => evidence.filter((item) => item.kind === kind).length;

/** Sentences about decisions. None of them says anything about the person. */
export const SIGNAL_TEXTS: Readonly<Record<BehaviorSignalType, Readonly<{
  summary: (found: Found) => string;
  suggestion: string;
  /** What Iuno does because of it. */
  effect: string;
  /** Goes with a recommendation in which it plays a part. */
  inRecommendation: string;
}>>> = {
  fomo: {
    summary: ({ evidence, considered }) => `${evidence.length} dari ${considered} pembelianmu dalam ${inMonths(fomo.windowDays)} terakhir terjadi setelah harganya naik paling sedikit ${fomo.sharpRisePercent}% dalam ${fomo.riseDays} hari, dan catatanmu di sekitarnya menunjukkan keputusan yang mendesak.`,
    suggestion: "Beri jeda sebelum membeli, lalu bandingkan dengan pembelianmu yang lain.",
    effect: `Rekomendasi beli punya jeda pertimbangan ${CONSIDERATION_PAUSE_HOURS} jam. Kamu tetap bisa menerimanya lebih cepat dengan menulis alasan.`,
    inRecommendation: `Beberapa pembelianmu terjadi tak lama setelah harganya naik tajam. Karena itu rekomendasi ini punya jeda pertimbangan ${CONSIDERATION_PAUSE_HOURS} jam. Untuk menerimanya lebih cepat, tulis alasanmu.`,
  },
  loss_aversion: {
    summary: (found) => `${count(found, "quick_loss_sale")} dari ${found.considered} penjualanmu dalam setahun terakhir rugi dan terjadi dalam ${losses.quickSaleDays} hari setelah membeli. Sementara itu, ${count(found, "holding_without_thesis")} kepemilikan yang sudah lebih dari ${losses.holdingDays} hari belum punya catatan alasan di jurnal.`,
    suggestion: "Untuk setiap kepemilikan, tulis alasan, jangka waktu, dan dalam kondisi apa kamu akan menjualnya.",
    effect: "Rekomendasi beli mengingatkanmu menulis rencana jual lebih dulu. Aksi dan nominalnya tidak berubah.",
    inRecommendation: "Beberapa penjualanmu terjadi cepat saat rugi, sedangkan ada kepemilikan lama yang belum punya catatan alasan. Sebelum membeli, tulis di jurnal alasanmu dan dalam kondisi apa kamu akan menjual.",
  },
  recency_bias: {
    summary: ({ evidence, considered }) => `${evidence.length} dari ${considered} jual belimu dalam setahun terakhir mengikuti arah harga ${inMonths(recency.recentDays)} terakhir, padahal arah sebelumnya berlawanan.`,
    suggestion: "Lihat juga kinerja 1 dan 3 tahun serta penurunan terdalamnya sebelum memutuskan.",
    effect: "Rekomendasi beli mengingatkanmu melihat kinerja jangka panjang. Aksi dan nominalnya tidak berubah.",
    inRecommendation: `Beberapa jual belimu mengikuti arah harga ${inMonths(recency.recentDays)} terakhir. Sebelum memutuskan, lihat juga kinerja 1 dan 3 tahun serta penurunan terdalamnya di halaman instrumennya.`,
  },
  risk_drift: {
    summary: ({ evidence, considered }) => `${evidence.length} dari ${considered} pembelianmu sejak profil risikomu dinilai punya tingkat risiko di atas batasmu.`,
    suggestion: "Nilai ulang profil risikomu, supaya batasnya cocok dengan keadaanmu sekarang.",
    effect: `Instrumen dengan tingkat risiko ${AGGRESSIVE_RISK_LEVEL} ke atas tidak direkomendasikan sampai profil risikomu dinilai ulang.`,
    inRecommendation: `Instrumen dengan tingkat risiko ${AGGRESSIVE_RISK_LEVEL} ke atas ditahan dulu, karena beberapa pembelianmu melebihi batas risikomu. Nilai ulang profil risikomu, lalu minta rekomendasi lagi.`,
  },
  budget_drift: {
    summary: ({ evidence, considered }) => {
      const isCashInTrouble = evidence.some((item) => item.kind === "month_over_budget" && item.exceedsRemainingCash);
      return `Setoran bersihmu melebihi rencana di ${evidence.length} dari ${considered} bulan terakhir.${isCashInTrouble ? " Sebagian juga melebihi sisa pemasukanmu setelah pengeluaran." : ""}`;
    },
    suggestion: "Periksa kondisi keuanganmu, lalu simpan lagi dengan angka yang berlaku sekarang.",
    effect: "Iuno tidak menyarankan nominal pembelian sampai kondisi keuanganmu dikonfirmasi.",
    inRecommendation: "Iuno belum menyarankan nominal, karena setoranmu belakangan ini melebihi rencana. Simpan ulang kondisi keuanganmu untuk mengonfirmasinya, lalu minta rekomendasi lagi.",
  },
};

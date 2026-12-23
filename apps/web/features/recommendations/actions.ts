import type { RecommendationAction } from "@iuno/contracts";
import type { IconName } from "@/components/icons";
import type { Badge } from "@/components/ui/badge";

type ActionText = {
  label: string;
  icon: IconName;
  tone: React.ComponentProps<typeof Badge>["variant"];
  /** What it means for the money. Not buying is an answer too, not a failure. */
  meaning: string;
};

export const ACTIONS: Record<RecommendationAction, ActionText> = {
  CONSIDER_BUY: { label: "Pertimbangkan membeli", icon: "check", tone: "positive", meaning: "Ada pembelian yang cocok dengan tujuan, batas, dan uangmu. Kamu yang memutuskan dan melakukan transaksinya." },
  ACCUMULATE_CASH: { label: "Kumpulkan uang dulu", icon: "wallet", tone: "default", meaning: "Menyimpan uang ini adalah pilihan yang paling sesuai sekarang. Belum ada yang perlu dibeli." },
  HOLD: { label: "Tidak perlu membeli", icon: "shield", tone: "default", meaning: "Portofoliomu tidak membutuhkan pembelian baru sekarang. Uangnya tetap disimpan." },
  WATCH: { label: "Pantau dulu", icon: "clock", tone: "default", meaning: "Ada yang cocok, tetapi belum waktunya membeli. Uangnya tetap disimpan." },
  REVIEW: { label: "Tinjau portofolio", icon: "alert", tone: "warning", meaning: "Ada kepemilikan yang melewati batasmu. Tinjau itu dulu sebelum menambah apa pun." },
  INSUFFICIENT_DATA: { label: "Data belum cukup", icon: "info", tone: "neutral", meaning: "Iuno tidak menebak. Uangnya tetap disimpan sampai datanya lengkap." },
};

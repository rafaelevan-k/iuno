import type { OnboardingStep } from "@/lib/api/onboarding";

type StepText = { label: string; title: string; description: string };

export const STEP_TEXT: Record<OnboardingStep, StepText> = {
  consent: {
    label: "Persetujuan",
    title: "Mulai dengan kendali yang jelas.",
    description: "Iuno membantu kamu mengambil keputusan, tetapi bukan penasihat investasi dan tidak pernah bertransaksi sendiri. Baca kedua teks ini sebelum melanjutkan.",
  },
  baseline: {
    label: "Keuangan",
    title: "Catat kondisi keuanganmu.",
    description: "Rekomendasi nominal baru aktif setelah arus kas, utang, dana darurat, dan budget investasimu tercatat.",
  },
  risk_profile: {
    label: "Risiko",
    title: "Kenali batas risikomu.",
    description: "Kemampuan menanggung rugi dan kenyamananmu terhadap rugi dinilai terpisah. Yang paling rendah menjadi batas.",
  },
  goals: {
    label: "Tujuan",
    title: "Beri setiap rupiah sebuah tujuan.",
    description: "Target, tanggal, dan prioritas menentukan risiko yang masih masuk akal untuk uang itu.",
  },
  portfolio: {
    label: "Portofolio",
    title: "Catat investasi yang sudah ada.",
    description: "Langkah ini boleh dilewati. Iuno tidak pernah meminta password akun broker atau bank.",
  },
  confirmation: {
    label: "Konfirmasi",
    title: "Periksa sebelum mulai.",
    description: "Pastikan semua jawabanmu sudah sesuai. Semuanya tetap bisa diubah nanti.",
  },
};

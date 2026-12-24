import type { ExplanationFallback } from "@iuno/contracts";

/** Why no model answered. Each of them finishes "karena …". */
export const AI_FAILURE_REASONS: Record<ExplanationFallback, string> = {
  not_configured: "AI belum diatur di server Iuno",
  no_price: "harga model AI yang dipakai belum diisi di server",
  not_evaluated: "model AI yang dipakai belum lolos evaluasi Iuno",
  turned_off: "AI sedang kamu matikan di pengaturan",
  no_consent: "kamu belum mengizinkan pemrosesan oleh AI",
  budget_used_up: "sisa budget AI bulan ini tidak cukup",
  provider_failed: "layanan AI sedang terganggu",
  account_problem: "akun layanan AI di server perlu diperiksa",
  answer_rejected: "jawaban AI tidak lolos pemeriksaan Iuno",
  private_reason: "alasannya memakai pola keputusanmu, yang tidak dikirim ke AI",
};

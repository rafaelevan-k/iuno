import type { ExplanationFallback, Recommendation } from "@iuno/contracts";
import { Icon } from "@/components/icons";

/** Finishes "karena …". */
const FALLBACK_REASONS: Record<ExplanationFallback, string> = {
  not_configured: "AI belum diatur di server Iuno",
  no_price: "harga model AI yang dipakai belum diisi di server",
  not_evaluated: "model AI yang dipakai belum lolos evaluasi Iuno",
  turned_off: "AI sedang kamu matikan di pengaturan",
  no_consent: "kamu belum mengizinkan pemrosesan oleh AI",
  budget_used_up: "sisa budget AI bulan ini tidak cukup",
  provider_failed: "layanan AI sedang terganggu",
  account_problem: "akun layanan AI di server perlu diperiksa",
  answer_rejected: "jawaban AI tidak lolos pemeriksaan Iuno",
};

/** Says who wrote the sentences on this page, so nobody takes the words of a model for a calculation. */
export function ExplanationNote({ explanation }: Pick<Recommendation, "explanation">) {
  const isByAi = explanation.writtenBy === "ai";
  return (
    <p className="m-0 flex max-w-[720px] items-start gap-3 text-sm leading-relaxed text-muted-foreground">
      <Icon name={isByAi ? "spark" : "info"} className="mt-0.5 size-4 shrink-0 text-iuno-blue-soft" />
      <span>{isByAi
        ? `Kalimatnya ditulis AI dari ${explanation.provider.name} dan sudah dicocokkan dengan datamu. Hasil, nominal, dan jumlah unitnya dihitung Iuno.`
        : `Penjelasannya memakai kalimat baku Iuno, karena ${FALLBACK_REASONS[explanation.reason]}. Hasil hitungannya tetap sama.`}</span>
    </p>
  );
}

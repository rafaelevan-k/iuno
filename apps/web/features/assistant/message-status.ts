import type { AssistantFailure, AssistantMessage, AssistantStage } from "@iuno/contracts";
import { AI_FAILURE_REASONS } from "@/lib/ai-reasons";
import { formatDateTime } from "@/lib/format";

const STAGES: Record<AssistantStage, string> = {
  data: "Mengumpulkan data yang kamu izinkan…",
  answer: "AI menyusun jawabannya, lalu Iuno memeriksanya…",
};

/** Where a question is, or how it ended. Read out whenever it changes. */
export function describeStatus({ status, events, completedAt }: Pick<AssistantMessage, "status" | "events" | "completedAt">): string {
  switch (status) {
    case "completed": return `Dijawab ${formatDateTime(completedAt)}`;
    case "failed": return "Tidak ada jawaban";
    case "cancelled": return "Kamu membatalkan pertanyaan ini";
    default: {
      const failed = events.filter((event) => event.type === "retrying");
      // Every attempt starts over.
      const stage = events.slice(events.findLastIndex(({ type }) => type === "retrying") + 1).findLast((event) => event.type === "stage")?.stage;
      const again = failed.length === 0 ? "" : ` Percobaan ke-${failed.length + 1}, karena yang sebelumnya ${failed.at(-1)?.reason === "timeout" ? "terlalu lama" : "mengalami kendala teknis"}.`;
      return `${stage === undefined ? "Menunggu giliran…" : STAGES[stage]}${again}`;
    }
  }
}

/** What to do about it, for the failures that asking again does not solve by itself. */
const NEXT_STEPS: Record<AssistantFailure, string> = {
  not_configured: "Isi API key penyedia AI di server, lalu tanyakan lagi.",
  no_price: "Isi harga modelnya di server, supaya budgetmu bisa dijaga.",
  not_evaluated: "Jalankan evaluasinya di server, lalu tanyakan lagi.",
  turned_off: "Nyalakan AI lagi, lalu tanyakan lagi.",
  no_consent: "Beri izin dulu, lalu tanyakan lagi.",
  budget_used_up: "Budget dihitung ulang mulai tanggal 1 bulan depan.",
  provider_failed: "Coba lagi beberapa menit lagi.",
  account_problem: "Periksa API key dan saldo akunnya, lalu tanyakan lagi.",
  answer_rejected: "Tanyakan dengan kata lain, atau sebutkan satu instrumen atau tujuan.",
  timeout: "Coba tanyakan lagi. Pertanyaan tentang satu hal biasanya lebih cepat dijawab.",
  error: "Coba lagi beberapa saat.",
};

export function describeFailure(failure: AssistantFailure): string {
  const reason = failure === "timeout" ? "waktunya habis" : failure === "error" ? "Iuno mengalami kendala teknis" : AI_FAILURE_REASONS[failure];
  return `Pertanyaan ini belum terjawab, karena ${reason}. ${NEXT_STEPS[failure]}`;
}

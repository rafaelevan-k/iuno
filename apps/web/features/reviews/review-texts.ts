import type { OutcomeReviewItem, ProcessCheck, ProcessCheckType, ProcessScore, ThesisStatus } from "@iuno/contracts";
import type { IconName } from "@/components/icons";
import type { Badge } from "@/components/ui/badge";

export const CHECKS: Record<ProcessCheckType, string> = {
  budget: "Sesuai budget",
  risk: "Sesuai batas risiko",
  thesis: "Alasannya tertulis",
  pause: "Menunggu jeda pertimbangan",
  triggers: "Pemicu pembatalan diperiksa",
};

type Tone = React.ComponentProps<typeof Badge>["variant"];
/** None of them is an alarm: what was missed is something to learn from. */
export const RESULTS: Record<ProcessCheck["result"], { label: string; icon: IconName; tone: Tone }> = {
  met: { label: "Terpenuhi", icon: "check", tone: "default" },
  not_met: { label: "Belum terpenuhi", icon: "info", tone: "neutral" },
  not_applicable: { label: "Tidak berlaku", icon: "minus", tone: "neutral" },
  unknown: { label: "Belum bisa dinilai", icon: "minus", tone: "neutral" },
};

export const THESES: Record<ThesisStatus, { label: string; about: string }> = {
  holds: { label: "Masih berlaku", about: "Alasan utamanya masih sama seperti waktu itu." },
  changed: { label: "Berubah sebagian", about: "Ada yang bergeser, tetapi belum membatalkan alasannya." },
  broken: { label: "Tidak berlaku lagi", about: "Hal yang membuatmu memutuskan ini sudah tidak ada." },
};

export const describeScore = ({ met, assessed }: ProcessScore) => `${met} dari ${assessed} pemeriksaan terpenuhi`;

const SOURCES: Record<OutcomeReviewItem["source"]["type"], string> = { journal_entry: "Dari jurnal", decision: "Rekomendasi yang ditunda" };
export const sourceOf = ({ source }: Pick<OutcomeReviewItem, "source">) => SOURCES[source.type];
export const titleOf = ({ instrument, source }: Pick<OutcomeReviewItem, "instrument" | "source">) => instrument?.name ?? (source.type === "decision" ? "Rekomendasi yang ditunda" : "Entri jurnal");

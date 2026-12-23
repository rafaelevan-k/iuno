import { RecommendationStageSchema, type RecommendationFailure, type RecommendationJob, type RecommendationStage } from "@iuno/contracts";

export const STAGES: Record<RecommendationStage, { label: string; description: string }> = {
  data: { label: "Mengumpulkan data", description: "Profil, portofolio, harga, dan katalog, semuanya dari saat yang sama." },
  eligibility: { label: "Memeriksa kelayakan", description: "Instrumen yang melanggar batasmu disingkirkan." },
  scoring: { label: "Memberi skor", description: "Yang lolos dibandingkan dengan aturan yang tetap." },
  allocation: { label: "Membagi uang", description: "Sampai nominal dan unit yang benar-benar bisa dibeli." },
  explanation: { label: "Menyusun penjelasan", description: "Alasan, risiko, dan asumsinya." },
  validation: { label: "Memeriksa hasil", description: "Angka dan alasannya harus cocok sebelum ditampilkan." },
};

export type StageState = "done" | "running" | "waiting" | "stopped" | "skipped";
export type Progress = {
  stages: { stage: RecommendationStage; state: StageState }[];
  /** Counted from 1; null while it waits for its turn. */
  current: number | null;
  /** Failed attempts, and why the last one of them failed. */
  failedAttempts: number;
  lastFailure: RecommendationFailure | null;
};

/** Where a job is, from nothing but what happened to it. */
export function describeProgress({ events, completedAt, status }: Pick<RecommendationJob, "events" | "completedAt" | "status">): Progress {
  const failures = events.filter((event) => event.type === "retrying");
  // Every attempt starts over.
  const attempt = events.slice(events.findLastIndex(({ type }) => type === "retrying") + 1);
  const last = attempt.findLast((event) => event.type === "stage");
  const reached = last === undefined ? -1 : RecommendationStageSchema.options.indexOf(last.stage);
  const isOver = completedAt !== null;
  const stateOf = (index: number): StageState => {
    if (index < reached || status === "completed") return "done";
    if (index === reached) return isOver ? "stopped" : "running";
    return isOver ? "skipped" : "waiting";
  };
  return {
    stages: RecommendationStageSchema.options.map((stage, index) => ({ stage, state: stateOf(index) })),
    current: reached === -1 || isOver ? null : reached + 1,
    failedAttempts: failures.length,
    lastFailure: failures.at(-1)?.reason ?? null,
  };
}

import type { GoalStatus } from "@iuno/contracts";

/** 1 is the most important. */
export const PRIORITIES: Record<number, string> = {
  1: "1 · Paling penting",
  2: "2 · Penting",
  3: "3 · Sedang",
  4: "4 · Kurang penting",
  5: "5 · Paling akhir",
};

export const STATUS_LABELS: Record<GoalStatus, string> = { active: "Aktif", paused: "Dijeda", completed: "Selesai", archived: "Diarsipkan" };

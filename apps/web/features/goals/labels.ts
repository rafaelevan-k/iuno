import type { GoalStatus } from "@iuno/contracts";

/** 1 is the most important. */
export const PRIORITIES: Record<number, string> = {
  1: "1, paling penting",
  2: "2, penting",
  3: "3, sedang",
  4: "4, kurang penting",
  5: "5, paling akhir",
};

export const STATUS_LABELS: Record<GoalStatus, string> = { active: "Aktif", paused: "Dijeda", completed: "Selesai", archived: "Diarsipkan" };

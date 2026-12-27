import type { CreateProductEvent } from "@iuno/contracts";
import { apiRequest } from "@/lib/api/client";
import { sincePageOpened } from "@/lib/page-opening";

/** From when this tab loaded Iuno until it loads it again. Kept nowhere, so it cannot link two visits. */
let visitId: string | undefined;
const visit = () => visitId ??= crypto.randomUUID();

/** Counts how Iuno is used, in its own database. When that fails, only the count is wrong. */
function count(event: CreateProductEvent): void {
  if (!navigator.onLine) return;
  void apiRequest("/v1/product-events", null, { method: "POST", body: JSON.stringify(event), keepalive: true }).catch(() => undefined);
}

export const countStart = () => count({ name: "app_started", subjectId: visit() });
/** The page had to give way to an error, perhaps before its start was counted. */
export function countCrash(): void {
  countStart();
  count({ name: "app_crashed", subjectId: visit() });
}
export const countOpenedRecommendation = (id: string) => count({ name: "recommendation_opened", subjectId: id });

const LONGEST_WAIT_MS = 600_000;

/** Call it when the numbers are there. In a tab that nobody looks at, the browser takes its time. */
export function countShownDashboard(): void {
  const durationMs = Math.round(sincePageOpened());
  if (document.visibilityState === "visible" && durationMs <= LONGEST_WAIT_MS) count({ name: "dashboard_shown", subjectId: crypto.randomUUID(), durationMs });
}

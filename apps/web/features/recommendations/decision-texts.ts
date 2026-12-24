import type { DecisionKind, RecommendationAction } from "@iuno/contracts";
import type { IconName } from "@/components/icons";
import type { Badge } from "@/components/ui/badge";

type DecisionText = { choice: string; done: string; icon: IconName; tone: React.ComponentProps<typeof Badge>["variant"] };

export const DECISIONS: Record<DecisionKind, DecisionText> = {
  accept: { choice: "Terima", done: "Diterima", icon: "check", tone: "positive" },
  reject: { choice: "Tolak", done: "Ditolak", icon: "close", tone: "neutral" },
  defer: { choice: "Tunda", done: "Ditunda", icon: "clock", tone: "warning" },
};

/** What the choice means. Accepting only involves a purchase when that is what was recommended. */
export const explainChoice = (decision: DecisionKind, action: RecommendationAction): string => ({
  accept: action === "CONSIDER_BUY" ? "Saya sudah atau akan membelinya sendiri di luar Iuno." : "Saya mengikuti hasil ini.",
  reject: action === "CONSIDER_BUY" ? "Saya tidak membelinya." : "Saya tidak mengikuti hasil ini.",
  defer: "Saya memutuskan nanti.",
})[decision];

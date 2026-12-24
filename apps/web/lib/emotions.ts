import type { Emotion } from "@iuno/contracts";

/** From calm to restless. Only ever chosen by the user. */
export const EMOTION_LABELS: Record<Emotion, string> = {
  calm: "Tenang",
  confident: "Yakin",
  excited: "Antusias",
  unsure: "Ragu",
  worried: "Khawatir",
  afraid: "Takut",
  rushed: "Terburu-buru",
  missing_out: "Takut ketinggalan",
  regretful: "Menyesal",
};

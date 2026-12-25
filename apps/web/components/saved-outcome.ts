import { toast } from "@/components/ui/toast";
import type { Saved } from "@/lib/queries/changes";

/** What to tell the user after a change. `info` when something is still open. */
export type SavedOutcome = { kind: "success" | "info"; title: string; description?: string | undefined };

/** `done` is what to say when the server has it. */
export function describeSaved({ at, isMerged }: Saved, done: Omit<SavedOutcome, "kind">): SavedOutcome {
  if (at === "device") return { kind: "info", title: "Tersimpan di perangkat ini", description: "Iuno mengirimnya otomatis begitu server bisa dihubungi." };
  if (at === "conflict") return { kind: "info", title: "Perlu kamu pilih", description: "Data ini juga diubah dari tempat lain. Perubahanmu disimpan, tetapi belum berlaku sampai kamu memilih." };
  if (at === "nowhere") return { kind: "success", title: "Perubahan dibuang", description: "Belum sempat terkirim, jadi server tidak pernah memilikinya." };
  return { kind: "success", ...done, ...(isMerged ? { description: "Digabung dengan perubahan dari tempat lain." } : {}) };
}

export const announce = ({ kind, title, description }: SavedOutcome) => { toast[kind](title, description); };

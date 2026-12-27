import type { ValidationIssue } from "@iuno/contracts";
import type { Pending } from "@/lib/offline/pending";
import { describeApiError } from "@/lib/api/errors";
import { errorOf } from "@/lib/queries/changes";

const KINDS = {
  transaction: { create: "Transaksi baru", update: "Koreksi", delete: "Pembatalan" },
  journal_entry: { create: "Jurnal baru", update: "Perubahan jurnal", delete: "Penghapusan jurnal" },
} as const satisfies Record<Pending["entity"], Record<Pending["kind"], string>>;
export const describeKind = ({ entity, kind }: Pick<Pending, "entity" | "kind">) => KINDS[entity][kind];

export const STATUS = {
  waiting: { label: "Belum terkirim", tone: "neutral", icon: "clock" },
  failed: { label: "Perlu diperbaiki", tone: "negative", icon: "alert" },
  conflict: { label: "Perlu kamu pilih", tone: "warning", icon: "info" },
} as const satisfies Record<Pending["status"], object>;

/** Our own rules explain themselves; the built-in checks of the schema do not. */
export function describeRefusal(issues: readonly ValidationIssue[], error: unknown): string {
  const own = issues.filter(({ code }) => code === "custom").map(({ message }) => message);
  return own.length > 0 ? own.join(" ") : describeApiError(error);
}

/** Why it is not on the server, or null when it is only waiting for its turn. */
export function describeObstacle({ status, problem }: Pick<Pending, "status" | "problem">): string | null {
  if (status === "conflict") return "Data ini juga diubah dari tempat lain. Perubahanmu disimpan, dan yang dipakai tetap versi di server sampai kamu memilih.";
  if (problem === null) return null;
  const reason = describeRefusal(problem.issues, errorOf(problem));
  return status === "waiting" ? `${reason} Iuno mencobanya lagi otomatis.` : reason;
}

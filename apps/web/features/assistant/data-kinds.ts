import type { AssistantDataKind, AssistantGap } from "@iuno/contracts";

type Step = { href: string; label: string };

/** Each kind of data that a question can take along, and where it is recorded. */
export const DATA_KINDS: Record<AssistantDataKind, { label: string; contents: string; record: Step }> = {
  portfolio: { label: "Portofolio", contents: "Nilai, kas, laba rugi, dan porsi tiap kepemilikan.", record: { href: "/portfolio", label: "Catat transaksi" } },
  goals: { label: "Tujuan", contents: "Nama, target, dan kemajuan tujuan yang aktif.", record: { href: "/goals", label: "Buat tujuan" } },
  finances: { label: "Kondisi keuangan", contents: "Pemasukan, pengeluaran, utang, dana darurat, dan budget investasi.", record: { href: "/settings/finances", label: "Isi kondisi keuangan" } },
  risk_profile: { label: "Profil risiko", contents: "Batas risiko dan skor penilaianmu.", record: { href: "/settings/risk-profile", label: "Isi profil risiko" } },
  journal: { label: "Jurnal", contents: "Alasan dan harapan di entri yang kamu izinkan. Perasaanmu tidak ikut.", record: { href: "/behavior", label: "Buka jurnal" } },
};

export const ALL_KINDS = Object.keys(DATA_KINDS) as AssistantDataKind[];

/** Where a gap can be closed; null when there is nothing to fill in. */
export function stepFor({ code, dataKind }: AssistantGap): Step | null {
  switch (code) {
    case "nothing_recorded": return dataKind && DATA_KINDS[dataKind].record;
    case "journal_not_allowed": return DATA_KINDS.journal.record;
    case "cash_incomplete": return { href: "/portfolio", label: "Catat setoran" };
    case "price": return { href: "/explore", label: "Perbarui harga" };
    default: return null;
  }
}

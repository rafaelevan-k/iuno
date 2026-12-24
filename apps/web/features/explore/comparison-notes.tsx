import type { ComparisonIssue, Instrument, InstrumentComparison } from "@iuno/contracts";
import { IconDisc } from "@/components/data/icon-disc";
import { formatDate } from "@/lib/format";
import { describeMonths, listNames } from "./labels";

const UNKNOWN_FACTS: Record<Extract<ComparisonIssue, { code: "unknown" }>["fact"], string> = {
  category: "Kategori",
  benchmark: "Tolok ukur",
  horizonMonthsMinimum: "Jangka waktu",
  maturityDate: "Jatuh tempo",
};

/** What to keep in mind, in one or two sentences. */
function describeIssue(issue: ComparisonIssue, instruments: readonly Instrument[], pricesThrough: string | null): string {
  const names = (ids: readonly string[]) => listNames(ids.map((id) => instruments.find((instrument) => instrument.id === id)?.name ?? "instrumen lain"));
  const isEquity = instruments[0]?.assetClass === "equity";
  const isBond = instruments[0]?.assetClass.endsWith("_bond");
  switch (issue.code) {
    case "asset_class": return "Kelas asetnya berbeda. Angka reksa dana, obligasi, dan saham artinya tidak sama, jadi Iuno tidak menaruhnya berdampingan.";
    case "not_found": return `${issue.instrumentIds.length} instrumen dari tautan ini tidak ada di katalog, jadi tidak ikut dibandingkan.`;
    case "merged": return `Tautan ini memuat ${names(issue.instrumentIds)} dua kali, karena instrumen gandanya sudah digabung.`;
    case "category": return `${isEquity ? "Sektornya" : "Kategorinya"} berbeda. Perbedaan angkanya bisa berasal dari jenis produknya, bukan dari pengelolaannya.`;
    case "benchmark": return "Tolok ukurnya berbeda, jadi selisih dengan tolok ukur tidak bisa dibandingkan langsung.";
    case "horizon": return `${isBond ? "Sisa waktunya" : "Jangka waktunya"} jauh berbeda, dari ${describeMonths(issue.shortestMonths)} sampai ${describeMonths(issue.longestMonths)}. Keduanya belum tentu cocok untuk tujuan yang sama.`;
    case "unknown": return `${isEquity && issue.fact === "category" ? "Sektor" : UNKNOWN_FACTS[issue.fact]} ${names(issue.instrumentIds)} belum diketahui, jadi Iuno belum bisa memastikan perbandingannya sepadan.`;
    case "price_dates": return `Harga ${names(issue.instrumentIds)} baru sampai ${formatDate(pricesThrough)}. Semua hitungan berhenti di tanggal itu supaya rentang waktunya sama.`;
  }
}

export function ComparisonNotes({ comparison: { issues, instruments, pricesThrough, comparable } }: { comparison: InstrumentComparison }) {
  if (issues.length === 0) return null;
  const shown = instruments.map(({ instrument }) => instrument);
  return (
    <section aria-label={comparable ? "Yang perlu diperhatikan" : "Belum bisa dibandingkan"} className="flex flex-col gap-4 rounded-xl bg-card p-5 shadow-lit sm:flex-row sm:p-6">
      <IconDisc icon="alert" tone="warning" />
      <div className="grid min-w-0 gap-2">
        <h2 className="m-0 text-lg font-strong tracking-title">{comparable ? "Yang perlu diperhatikan" : "Belum bisa dibandingkan"}</h2>
      <ul className="m-0 grid max-w-[80ch] list-none gap-2 p-0 text-sm leading-relaxed text-muted-foreground">
        {issues.map((issue) => <li key={issue.code === "unknown" ? issue.fact : issue.code}>{describeIssue(issue, shown, pricesThrough)}</li>)}
      </ul>
      </div>
    </section>
  );
}

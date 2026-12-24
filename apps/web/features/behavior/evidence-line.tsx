import type { BehaviorEvidence } from "@iuno/contracts";
import { BEHAVIOR_RULES } from "@iuno/domain/behavior";
import Link from "next/link";
import { recommendationPage } from "@/features/recommendations/request-address";
import { journalEntryPage } from "@/lib/behavior-address";
import { formatDate, formatMoney, formatPercent, signOf } from "@/lib/format";

type EvidenceLink = { label: string; href: string };
type Described = { text: string; links: EvidenceLink[] };

const monthFormat = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const describeChange = (percent: string) => {
  const sign = signOf(percent);
  return sign === 0 ? "tidak berubah" : `${sign > 0 ? "naik" : "turun"} ${formatPercent(percent.replace("-", ""))}`;
};

/** What was recorded in that period, so that the user can check it. */
const transactionsPage = (filters: Record<string, string>) => `/portfolio?${new URLSearchParams({ tab: "transactions", ...filters })}`;
const tradeLink = ({ date, instrument }: { date: string; instrument: { id: string } }): EvidenceLink =>
  ({ label: "Lihat transaksi", href: transactionsPage({ instrument: instrument.id, from: date, to: date }) });

function lastDayOf(month: string) {
  const end = new Date(`${month}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return end.toISOString().slice(0, 10);
}

export function describeEvidence(evidence: BehaviorEvidence): Described {
  switch (evidence.kind) {
    case "purchase_after_rise": return {
      text: `Membeli ${evidence.instrument.name} pada ${formatDate(evidence.date)}, setelah harganya naik ${formatPercent(evidence.risePercent)} dalam ${BEHAVIOR_RULES.fomo.riseDays} hari. Kamu mencatat perasaan yang mendesak waktu itu.`,
      links: [
        tradeLink(evidence),
        ...(evidence.journalEntryId === null ? [] : [{ label: "Buka jurnal", href: journalEntryPage(evidence.journalEntryId) }]),
        ...(evidence.recommendationId === null ? [] : [{ label: "Buka rekomendasi", href: recommendationPage(evidence.recommendationId) }]),
      ],
    };
    case "quick_loss_sale": return {
      text: `Menjual ${evidence.instrument.name} pada ${formatDate(evidence.date)}, ${evidence.heldDays} hari setelah membeli, dengan rugi ${formatPercent(evidence.lossPercent)}.`,
      links: [tradeLink(evidence)],
    };
    case "holding_without_thesis": return {
      text: `${evidence.instrument.name}, dimiliki sejak ${formatDate(evidence.heldSince)}, belum punya catatan alasan di jurnal.`,
      links: [{ label: "Lihat kepemilikan", href: `/portfolio#instrument-${evidence.instrument.id}` }],
    };
    case "recent_trend_trade": return {
      text: `${evidence.side === "buy" ? "Membeli" : "Menjual"} ${evidence.instrument.name} pada ${formatDate(evidence.date)}. Harganya ${describeChange(evidence.recentPercent)} dalam ${BEHAVIOR_RULES.recency_bias.recentDays} hari sebelumnya, padahal sebelum itu ${describeChange(evidence.earlierPercent)}.`,
      links: [tradeLink(evidence)],
    };
    case "purchase_above_risk_limit": return {
      text: `Membeli ${evidence.instrument.name} pada ${formatDate(evidence.date)}. Tingkat risikonya ${evidence.riskLevel}, sedangkan batasmu ${evidence.limit}.`,
      links: [tradeLink(evidence)],
    };
    case "month_over_budget": return {
      text: `Setoran bersih di ${monthFormat.format(new Date(`${evidence.month}-01T00:00:00Z`))} ${formatMoney(evidence.deposited)}, sedangkan budgetmu ${formatMoney(evidence.budget)}.${evidence.exceedsRemainingCash ? " Ini juga melebihi sisa pemasukanmu setelah pengeluaran." : ""}`,
      links: [{ label: "Lihat setoran", href: transactionsPage({ type: "cash_deposit", from: `${evidence.month}-01`, to: lastDayOf(evidence.month) }) }],
    };
  }
}

/** One case that a pattern rests on, with the way to where it was recorded. */
export function EvidenceLine({ evidence }: { evidence: BehaviorEvidence }) {
  const { text, links } = describeEvidence(evidence);
  return (
    <li className="grid gap-1 border-l-2 border-border pl-4 text-sm leading-relaxed">
      <p className={evidence.counts ? "m-0 wrap-anywhere" : "m-0 text-muted-foreground wrap-anywhere"}>{!evidence.counts && <strong className="font-strong">Tidak dihitung. </strong>}{text}</p>
      <p className="m-0 flex flex-wrap gap-x-5">{links.map(({ label, href }) => <Link key={href} href={href} className="inline-flex min-h-touch items-center text-iuno-blue-soft underline-offset-4 hover:underline">{label}</Link>)}</p>
    </li>
  );
}

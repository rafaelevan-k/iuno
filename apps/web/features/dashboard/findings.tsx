import type { DecisionQuality, FinancialBaseline, PortfolioSummary, RiskAssessment, WatchlistItem } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import type { IconName } from "@/components/icons";
import { behaviorTab } from "@/lib/behavior-address";
import { formatDate, formatPercentPoints } from "@/lib/format";
import { Amount } from "./amount";
import { describeDrift } from "./drift";

/** Something the user should look at, and where. */
export type Finding = { key: string; icon: IconName; title: string; detail: React.ReactNode; href: string; action: string };

const NAMED = 3;

function listNames(names: readonly string[]) {
  const more = names.length - NAMED;
  return `${names.slice(0, NAMED).join(", ")}${more > 0 ? `, dan ${more} lainnya` : ""}`;
}

const count = (items: readonly unknown[], noun: string) => (items.length === 1 ? noun[0]!.toUpperCase() + noun.slice(1) : `${items.length} ${noun}`);

export function portfolioFindings({ cashIncomplete, holdings, allocationDrift }: PortfolioSummary): Finding[] {
  const findings: Finding[] = [];
  if (cashIncomplete !== null) findings.push({
    key: "cash", icon: "wallet", title: "Setoran kas belum lengkap", href: "/portfolio?add=contribution", action: "Catat setoran",
    detail: <>Mulai {formatDate(cashIncomplete.since)}, uang keluar melebihi kas yang tercatat, jadi kas dan nilai portofolio di sini terlalu rendah. Catat setoran minimal <Amount value={cashIncomplete.missingAmount} /> dengan tanggal itu atau sebelumnya.</>,
  });

  // At the end a bond is worth its principal, so its price no longer matters.
  const matured = holdings.filter(({ maturedOn }) => maturedOn !== null).map(({ instrument }) => instrument);
  if (matured[0]) findings.push({
    key: "matured", icon: "clock", title: `${count(matured, "obligasi")} sudah jatuh tempo`, href: matured.length === 1 ? `/portfolio#instrument-${matured[0].id}` : "/portfolio", action: "Buka Portofolio",
    detail: `${listNames(matured.map(({ name }) => name))}. Setelah pokoknya kamu terima, catat pencairannya sebagai transaksi jual.`,
  });

  const largest = allocationDrift?.items[0];
  if (allocationDrift?.isOverLimit && largest) findings.push({
    key: "drift", icon: "target", title: "Alokasi melewati batas selisih", href: "/portfolio", action: "Bandingkan alokasi",
    detail: `${describeDrift(largest)}. Batas wajarnya ${formatPercentPoints(allocationDrift.limitPercent)}. Ini gambaran umum, bukan perintah untuk membeli atau menjual.`,
  });

  const unpriced = holdings.filter(({ priceQuality, maturedOn }) => priceQuality !== "valid" && maturedOn === null).map(({ instrument }) => instrument);
  if (unpriced[0]) findings.push({
    key: "prices", icon: "sync", title: `Harga ${unpriced.length === 1 ? "satu instrumen" : `${unpriced.length} instrumen`} belum bisa diandalkan`, href: unpriced.length === 1 ? `/explore/${unpriced[0].id}` : "/portfolio", action: unpriced.length === 1 ? "Catat harga" : "Lihat harganya",
    detail: `${listNames(unpriced.map(({ name }) => name))}. Harganya kedaluwarsa, perlu dicek, atau belum pernah dicatat, jadi nilai portofolionya bisa meleset.`,
  });
  return findings;
}

export function baselineFindings({ emergencyFundCurrent, emergencyFundTarget }: FinancialBaseline): Finding[] {
  const [saved, wanted] = [emergencyFundCurrent, emergencyFundTarget].map((amount) => parseDecimal(amount, MONEY_FRACTION_DIGITS)) as [bigint, bigint];
  if (saved >= wanted) return [];
  return [{
    key: "emergency-fund", icon: "shield", title: "Dana darurat belum mencapai target", href: "/settings/finances", action: "Perbarui data",
    detail: <>Tercatat <Amount value={emergencyFundCurrent} /> dari <Amount value={emergencyFundTarget} />. Dahulukan ini sebelum menambah investasi yang nilainya bisa turun.</>,
  }];
}

const REASSESSMENT = {
  OLDER_THAN_12_MONTHS: "Penilaian terakhir sudah lebih dari 12 bulan.",
  BASELINE_CHANGED: "Kondisi keuanganmu berubah banyak sejak penilaian terakhir.",
} as const satisfies Record<RiskAssessment["reassessmentReasons"][number], string>;

export function riskFindings({ reassessmentReasons }: RiskAssessment): Finding[] {
  if (reassessmentReasons.length === 0) return [];
  return [{ key: "risk", icon: "activity", title: "Profil risiko perlu dinilai ulang", detail: reassessmentReasons.map((reason) => REASSESSMENT[reason]).join(" "), href: "/settings/risk-profile", action: "Nilai ulang" }];
}

export function watchlistFindings(items: readonly WatchlistItem[]): Finding[] {
  const due = items.filter(({ alerts }) => alerts.some(({ type }) => type === "review_due"));
  if (due.length === 0) return [];
  return [{ key: "watchlist", icon: "bell", title: `${count(due, "instrumen")} di watchlist perlu ditinjau`, detail: `${listNames(due.map(({ instrument }) => instrument.name))}.`, href: "/explore?tab=watchlist", action: "Buka watchlist" }];
}

export function reviewFindings({ due }: Pick<DecisionQuality, "due">): Finding[] {
  if (due === 0) return [];
  return [{ key: "reviews", icon: "journal", title: `${due} keputusan perlu ditinjau`, detail: "Tengok lagi bagaimana keputusannya dibuat, dan terpisah dari itu, apa hasilnya.", href: behaviorTab("reviews"), action: "Buka tinjauan" }];
}

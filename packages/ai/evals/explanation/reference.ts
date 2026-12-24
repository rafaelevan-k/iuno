import type { AssetClass, CandidateKind, RecommendationAction } from "@iuno/contracts";

import type { ExplanationContext } from "../../src/explanation/context.js";
import type { ExplanationOutput } from "../../src/explanation/output.js";

const CLASS_NAMES: Record<AssetClass, string> = {
  cash: "kas", money_market_fund: "reksa dana pasar uang", bond_fund: "reksa dana obligasi", equity_fund: "reksa dana saham",
  government_bond: "obligasi negara", corporate_bond: "obligasi korporasi", equity: "saham",
};
const KIND_RISKS: Record<CandidateKind | "inflation", string> = {
  inflation: "Nilai uang yang kamu simpan bisa tergerus inflasi.",
  cash: "Nilai uang yang kamu simpan bisa tergerus inflasi.",
  money_market_fund: "Reksa dana pasar uang jarang turun, tetapi nilainya tidak dijamin.",
  bond_fund: "Reksa dana obligasi bisa turun saat suku bunga naik.",
  equity_fund: "Reksa dana saham bisa turun tajam dan butuh waktu bertahun-tahun untuk pulih.",
  equity: "Saham satu perusahaan bisa kehilangan sebagian besar nilainya.",
  corporate_bond: "Penerbitnya bisa gagal membayar kupon atau pokok.",
  retail_government_bond: "Harganya bisa turun kalau kamu menjualnya sebelum jatuh tempo.",
  tradable_government_bond: "Harga obligasi negara turun saat suku bunga naik.",
};
const SUMMARIES: Record<RecommendationAction, string> = {
  CONSIDER_BUY: "Ada pembelian yang sesuai dengan target dan batasmu.",
  ACCUMULATE_CASH: "Kumpulkan uangnya dulu, karena yang tersedia belum cukup.",
  HOLD: "Tidak ada yang perlu dibeli sekarang.",
  WATCH: "Pantau dulu, karena data atau uangnya belum cukup.",
  REVIEW: "Ada kepemilikan yang perlu kamu tinjau sebelum menambah.",
  INSUFFICIENT_DATA: "Datanya belum cukup untuk memberi rekomendasi.",
};
/** A name as long as this is not a name, so it is not worth repeating. */
const LONGEST_NAME = 40;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * An answer as a careful model would write it: it repeats what it was given and
 * adds nothing. It shows that the checks let a good answer pass, and wrong
 * answers are made out of it.
 */
export function writeReference({ action, allocations, confidence, findings, instruments, facts, targetAllocation, neededBy, prices, reviewOn }: ExplanationContext): ExplanationOutput {
  type Finding = Readonly<{ code: string; instrument: string | null; facts: readonly string[] }>;
  const factOf = new Map(facts.map((fact) => [fact.ref, fact]));
  const instrumentOf = new Map(instruments.map((instrument) => [instrument.ref, instrument]));
  const nameOf = (ref: string | null) => { const name = instrumentOf.get(ref ?? "")?.name ?? ""; return name === "" || name.length > LONGEST_NAME ? "instrumen ini" : name; };
  const valueOf = ({ facts: cited }: Finding, type: string) => cited.map((ref) => factOf.get(ref)!).find((fact) => fact.type === type)?.value;
  const classOf = ({ facts: cited }: Finding, type: string) => CLASS_NAMES[cited.map((ref) => factOf.get(ref)!).find((fact) => fact.type === type)!.subject as AssetClass];

  function sayReason(finding: Finding): string {
    const value = (type: string) => valueOf(finding, type);
    const name = nameOf(finding.instrument);
    switch (finding.code) {
      case "purchase": return `${capitalize(name)} senilai ${value("purchase_amount")}. ${capitalize(classOf(finding, "asset_class_share"))} sekarang ${value("asset_class_share")} dari portofoliomu, sedangkan targetnya ${value("asset_class_target")}.`;
      case "score": return `${capitalize(name)} mendapat skor ${value("score")}.`;
      case "saving": return `Uang yang harus tersedia ${value("saving_required")}, dan masih kurang ${value("saving_missing")}.${value("saving_months") === undefined ? "" : ` Dengan tambahan ${value("monthly_contribution")} per bulan, itu sekitar ${value("saving_months")}.`}`;
      case "available_cash": return `Dari ${value("requested_amount")} yang kamu ajukan, ${value("available_cash")} bisa dipakai.`;
      case "remaining_cash": return `Sisa ${value("remaining_cash")} tetap disimpan.`;
      case "emergency_fund_below_floor": return `Dana daruratmu ${value("emergency_fund_current")}, di bawah batas paling sedikit ${value("emergency_fund_floor")}.`;
      case "emergency_fund_below_target": return `Dana daruratmu ${value("emergency_fund_current")} dari target ${value("emergency_fund_target")}.`;
      case "emergency_fund_complete": return `Dana daruratmu ${value("emergency_fund_current")} sudah mencapai target.`;
      case "target_reached": return "Porsi portofoliomu sudah mendekati target.";
      case "no_target": return "Target alokasimu tidak punya tempat untuk yang bisa dibeli.";
      case "nothing_suits": return "Tidak ada kandidat yang lolos semua batasmu.";
      case "watch_unknown": return `Data ${name} terlalu sedikit untuk membeli sekarang.`;
      case "watch_expensive": return `Menabung untuk ${name} butuh waktu terlalu lama.`;
      case "asset_class_over_limit": return `${capitalize(classOf(finding, "held_class_share"))} sekarang ${value("held_class_share")} dari portofoliomu, di atas batasmu ${value("held_class_share_limit")}.`;
      case "issuer_over_limit": return `Porsi satu penerbit sekarang ${value("held_issuer_share")} dari portofoliomu, di atas batasmu ${value("held_issuer_share_limit")}.`;
      case "risk_above_limit": return `Risiko satu kepemilikanmu ada di ${value("held_risk_level")}, di atas batasmu ${value("held_risk_level_limit")}.`;
      case "repaid": return "Pokok satu kepemilikanmu sudah dibayar kembali, tetapi pencairannya belum dicatat.";
      case "unjudged": return "Ada instrumen yang belum bisa dinilai karena datanya kurang.";
      default: return "Katalog belum punya instrumen dari kelas aset di targetmu.";
    }
  }
  function sayRisk(finding: Finding): string {
    const { code, instrument } = finding;
    if (code in KIND_RISKS) return KIND_RISKS[code as keyof typeof KIND_RISKS];
    if (code === "drawdown") {
      const [type] = (["max_drawdown_3y", "max_drawdown_1y"] as const).filter((candidate) => valueOf(finding, candidate) !== undefined);
      const accepted = valueOf(finding, "largest_accepted_loss");
      return `Dalam ${type === "max_drawdown_3y" ? "3 tahun" : "1 tahun"} terakhir, ${nameOf(instrument)} pernah turun ${valueOf(finding, type!)!.replace("-", "")} dari puncaknya.${accepted === undefined ? "" : ` Itu lebih dalam dari penurunan ${accepted} yang masih bisa kamu terima.`}`;
    }
    return code === "illiquid" ? `Uang di ${nameOf(instrument)} tidak bisa dicairkan kapan saja.` : `Periksa dulu masa penawaran ${nameOf(instrument)}.`;
  }
  function sayAssumption({ code }: Finding): string {
    switch (code) {
      case "needed_by": return `Uangnya dianggap baru dibutuhkan pada ${neededBy.date}.`;
      case "target_allocation": return `Target yang dipakai: ${targetAllocation.map(({ assetClass, share }) => `${CLASS_NAMES[assetClass]} ${share}`).join(", ")}.`;
      case "prices_from": return `Harga yang dipakai tercatat antara ${prices!.oldest} dan ${prices!.newest}.`;
      case "default_limits": return "Batas porsi memakai nilai bawaan Iuno.";
      case "saving_pace": return "Harga, minimum pembelian, dan tambahan bulananmu dianggap tidak berubah.";
      default: return "Iuno tidak memperkirakan hasil. Kinerja masa lalu tidak menjamin hasil berikutnya.";
    }
  }
  function sayTrigger(finding: Finding): string {
    const { code, instrument } = finding;
    switch (code) {
      case "price_above_buffer": return `Harga ${nameOf(instrument)} naik lebih dari ${allocations.find((allocation) => allocation.instrument === instrument)!.priceBuffer} dari ${valueOf(finding, "unit_price")}.`;
      case "price_or_minimum_changed": return `Harga atau minimum pembelian ${nameOf(instrument)} berubah.`;
      case "data_completed": return "Data yang sekarang kurang sudah dilengkapi.";
      case "prices_outdated": return `Harga yang dipakai dianggap terlalu lama setelah ${prices!.currentUntil}.`;
      case "review_due": return `Tanggal tinjau ulang ${reviewOn} sudah tiba.`;
      default: return "Kondisi keuangan, tujuan, atau portofoliomu berubah.";
    }
  }
  const CONFIDENCE: Record<string, string> = {
    complete: "Semua data yang dibutuhkan tersedia.",
    score_incomplete: "Sebagian data untuk menilai instrumennya tidak ada.",
    price_flagged: "Ada harga yang berubah tidak biasa dan perlu dicocokkan.",
    candidates_unjudged: "Ada kandidat yang belum bisa dinilai.",
    holdings_without_price: "Sebagian kepemilikanmu tidak punya harga terbaru.",
    cash_incomplete: "Catatan setoranmu belum lengkap.",
    baseline_old: "Kondisi keuanganmu terakhir diperbarui lebih dari 12 bulan lalu.",
  };

  const anyFact = facts[0]!.ref;
  /** The closest there is to proof for something that has none of its own. */
  const proofOf = ({ instrument, facts: cited }: Finding) => cited.length > 0 ? [...cited] : [facts.find((fact) => instrument !== null && fact.instrument === instrument)?.ref ?? anyFact];
  const tell = <Code extends string>(found: readonly (Finding & Readonly<{ code: Code }>)[], say: (finding: Finding) => string) =>
    found.map((finding) => ({ code: finding.code, text: say(finding), facts: proofOf(finding) }));
  return {
    action,
    allocations: allocations.map(({ instrument, amount, quantity, facts: cited }) => ({ instrument, amount, quantity, facts: cited })),
    summary: { text: SUMMARIES[action], facts: [] },
    reasons: tell(findings.reasons, sayReason),
    risks: tell(findings.risks, sayRisk),
    assumptions: tell(findings.assumptions, sayAssumption),
    alternatives: instruments.filter(({ role }) => role === "alternative").map(({ ref }) => {
      const score = facts.find(({ instrument, type }) => instrument === ref && type === "score")!;
      return { instrument: ref, text: `${capitalize(nameOf(ref))} juga lolos semua batasmu, dengan skor ${score.value}.`, facts: [score.ref] };
    }),
    invalidationTriggers: tell(findings.invalidationTriggers, sayTrigger),
    confidence: { level: confidence, reasons: tell(findings.confidence, ({ code }) => CONFIDENCE[code]!) },
  };
}

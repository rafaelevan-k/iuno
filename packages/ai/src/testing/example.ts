import type { ExplanationInput } from "../explanation/context.js";
import type { ExplanationOutput } from "../explanation/output.js";

/** Tells IDs apart at a glance: `exampleId("f", 3)` ends in 3 and holds an "f" in front. */
export const exampleId = (kind: "a" | "e" | "f", count: number) => `${kind.repeat(8)}-0000-4000-8000-${String(count).padStart(12, "0")}`;

const FUND = exampleId("a", 1);
const BOND_FUND = exampleId("a", 2);
const AT = "2026-12-24T01:00:00.000Z";
const PRICED = "2026-12-22T17:00:00.000Z";

const about = (instrumentId: string | null, subject: string | null = null) => ({ instrumentId, subject });
const factId = (count: number) => exampleId("f", count);

/** A decision to buy one fund, with another as the alternative. Nobody's real data. */
export const EXAMPLE_INPUT: ExplanationInput = {
  action: "CONSIDER_BUY",
  confidence: "medium",
  neededBy: { day: "2032-01-01", from: "goal" },
  reviewOn: "2027-01-24",
  prices: { oldest: new Date(PRICED), newest: new Date(PRICED), currentUntil: new Date("2026-12-29T17:00:00.000Z") },
  targetAllocation: { equity_fund: "60.0000", bond_fund: "40.0000", equity: "0" },
  instruments: [
    { id: FUND, name: "Reksa Dana Saham Contoh", symbol: "RDSC", assetClass: "equity_fund", kind: "equity_fund", role: "purchase", eligible: true, strengths: ["goalFit", "costEfficiency"], maturesOn: null, lockUpMonths: 0 },
    { id: BOND_FUND, name: "Reksa Dana Obligasi Contoh", symbol: null, assetClass: "bond_fund", kind: "bond_fund", role: "alternative", eligible: true, strengths: [], maturesOn: null, lockUpMonths: 0 },
  ],
  allocations: [{ instrumentId: FUND, amount: "199999.93", quantity: "131.2804", lotSize: "0.0001", priceBufferPercent: 2, limitedBy: "cash", factIds: [factId(4), factId(5)] }],
  findings: {
    reasons: [
      { code: "purchase", instrumentId: FUND, factIds: [factId(4), factId(5), factId(6), factId(7)] },
      { code: "score", instrumentId: FUND, factIds: [factId(8)] },
      { code: "available_cash", factIds: [factId(1), factId(2)] },
      { code: "emergency_fund_complete", factIds: [factId(3)] },
    ],
    risks: [{ code: "equity_fund", factIds: [] }, { code: "drawdown", instrumentId: FUND, factIds: [factId(9), factId(10)] }],
    assumptions: [{ code: "needed_by", factIds: [] }, { code: "target_allocation", factIds: [] }, { code: "no_forecast", factIds: [] }],
    invalidationTriggers: [{ code: "price_above_buffer", instrumentId: FUND, factIds: [factId(5)] }, { code: "review_due", factIds: [] }],
    confidence: [{ code: "cash_incomplete", factIds: [] }],
  },
  facts: [
    { id: factId(1), type: "requested_amount", value: "200000", unit: "idr", ...about(null), asOf: AT },
    { id: factId(2), type: "available_cash", value: "200000", unit: "idr", ...about(null), asOf: AT },
    { id: factId(3), type: "emergency_fund_current", value: "6600000", unit: "idr", ...about(null), asOf: AT },
    { id: factId(4), type: "purchase_amount", value: "199999.93", unit: "idr", ...about(FUND), asOf: AT },
    { id: factId(5), type: "unit_price", value: "1523.4567", unit: "idr", ...about(FUND), asOf: PRICED },
    { id: factId(6), type: "asset_class_share", value: "41.27", unit: "percent", ...about(null, "equity_fund"), asOf: AT },
    { id: factId(7), type: "asset_class_target", value: "60.0000", unit: "percent", ...about(null, "equity_fund"), asOf: AT },
    { id: factId(8), type: "score", value: "72.4583", unit: null, ...about(FUND), asOf: AT },
    { id: factId(9), type: "max_drawdown_3y", value: "-18.4321", unit: "percent", ...about(FUND), asOf: PRICED },
    { id: factId(10), type: "largest_accepted_loss", value: "20", unit: "percent", ...about(null), asOf: AT },
    { id: factId(11), type: "score", value: "64.1", unit: null, ...about(BOND_FUND), asOf: AT },
    // Belongs to something that was looked at but not shortlisted, so it stays behind.
    { id: factId(12), type: "score", value: "12.3", unit: null, ...about(exampleId("a", 9)), asOf: AT },
  ],
};

/** An answer to it that has nothing wrong with it. */
export const EXAMPLE_OUTPUT: ExplanationOutput = {
  action: "CONSIDER_BUY",
  allocations: [{ instrument: "i1", amount: "199999.93", quantity: "131.2804", facts: ["f4", "f5"] }],
  summary: { text: "Pertimbangkan Reksa Dana Saham Contoh senilai Rp199.999,93. Porsi reksa dana saham di portofoliomu masih di bawah target.", facts: ["f4", "f6", "f7"] },
  reasons: [
    { code: "purchase", text: "Reksa dana saham sekarang 41,27% dari portofoliomu, sedangkan targetnya 60%. Nominalnya Rp199.999,93 karena uang yang bisa dipakai sudah habis.", facts: ["f4", "f6", "f7"] },
    { code: "score", text: "Reksa Dana Saham Contoh mendapat skor 72,5 dari 100. Yang paling mendukung adalah kecocokan dengan tujuan dan biayanya.", facts: ["f8"] },
    { code: "available_cash", text: "Dari Rp200.000 yang kamu ajukan, semuanya bisa diinvestasikan.", facts: ["f1", "f2"] },
    { code: "emergency_fund_complete", text: "Dana daruratmu Rp6.600.000 sudah mencapai target.", facts: ["f3"] },
  ],
  risks: [
    { code: "equity_fund", text: "Reksa dana saham bisa turun tajam dan butuh waktu bertahun-tahun untuk pulih.", facts: ["f9"] },
    { code: "drawdown", text: "Dalam 3 tahun terakhir, Reksa Dana Saham Contoh pernah turun 18,43% dari puncaknya. Menurut jawabanmu, penurunan 20% masih bisa kamu terima.", facts: ["f9", "f10"] },
  ],
  assumptions: [
    { code: "needed_by", text: "Uang ini dianggap baru dibutuhkan pada 1 Januari 2032, menurut tanggal tujuanmu.", facts: [] },
    { code: "target_allocation", text: "Target yang dipakai adalah 60% reksa dana saham dan 40% reksa dana obligasi.", facts: [] },
    { code: "no_forecast", text: "Iuno tidak memperkirakan hasil. Kinerja masa lalu tidak menjamin hasil berikutnya.", facts: [] },
  ],
  alternatives: [{ instrument: "i2", text: "Reksa Dana Obligasi Contoh juga lolos semua batasmu, dengan skor 64,1 dari 100.", facts: ["f11"] }],
  invalidationTriggers: [
    { code: "price_above_buffer", text: "Harga Reksa Dana Saham Contoh naik lebih dari 2% dari Rp1.523,4567.", facts: ["f5"] },
    { code: "review_due", text: "Tanggal tinjau ulang 24 Januari 2027 sudah tiba.", facts: [] },
  ],
  confidence: { level: "medium", reasons: [{ code: "cash_incomplete", text: "Catatan setoranmu belum lengkap, jadi porsi portofoliomu bisa meleset.", facts: [] }] },
};

import { buildAssistantContext, type AssistantFactInput, type AssistantInput } from "../assistant/context.js";
import { GLOSSARY } from "../assistant/glossary.js";
import type { AssistantOutput } from "../assistant/output.js";
import { exampleId } from "./example.js";

const FUND = exampleId("a", 1);
const BOND_FUND = exampleId("a", 2);
const GOAL = exampleId("e", 1);
const PRICED = new Date("2026-12-23T10:00:00.000Z");
const fact = (label: string, value: string, unit: AssistantFactInput["unit"], changes: Partial<AssistantFactInput> = {}): AssistantFactInput =>
  ({ label, value, unit, about: null, asOf: PRICED, source: null, isChange: false, ...changes });
const ofFund = { about: { type: "instrument", id: FUND }, source: "Manual" } as const;
const ofBondFund = { about: { type: "instrument", id: BOND_FUND }, source: "Manual" } as const;

/** A question about a fund that lost money, with everything that can take part. Made up. */
export const EXAMPLE_ASSISTANT_INPUT: AssistantInput = {
  topic: "holding",
  question: "Apakah RDSC masih cocok untuk dana nikah? Aku berencana menambah Rp750.000.",
  today: "2026-12-24",
  earlier: [{ question: "Berapa nilai portofolioku?", answer: "Nilai portofoliomu Rp5.000.000." }],
  instruments: [
    { id: FUND, name: "Reksa Dana Saham Contoh", symbol: "RDSC", assetClass: "equity_fund", role: "asked" },
    { id: BOND_FUND, name: "Reksa Dana Obligasi Contoh", symbol: "RDOC", assetClass: "bond_fund", role: "comparable" },
  ],
  goals: [{ id: GOAL, name: "Dana Nikah" }],
  facts: [
    fact("Nilai seluruh portofolio", "5000000", "idr"),
    fact("Nilai sekarang", "1250000", "idr", ofFund),
    fact("Porsi dari portofolio", "25", "percent", ofFund),
    fact("Laba atau rugi yang belum direalisasi", "-187500.5", "idr", { ...ofFund, isChange: true }),
    fact("Return 1 tahun", "-8.25", "percent", { ...ofFund, isChange: true }),
    fact("Return 1 tahun", "5.4", "percent", { ...ofBondFund, isChange: true }),
    fact("Penurunan terdalam 3 tahun", "-31.2", "percent", { ...ofFund, isChange: true }),
    fact("Target tujuan", "50000000", "idr", { about: { type: "goal", id: GOAL } }),
    fact("Tanggal target", "2027-12-31", "date", { about: { type: "goal", id: GOAL } }),
    fact("Batas tingkat risiko", "4", "level"),
  ],
  journal: [{ id: exampleId("e", 2), instrumentId: FUND, writtenAt: new Date("2026-03-02T03:00:00.000Z"), thesis: "Kupegang minimal 5 tahun karena biayanya rendah.", expectation: null }],
  terms: GLOSSARY.filter(({ term }) => term === "Penurunan terdalam"),
  gaps: ["Harga RDOC belum diperbarui sejak 1 Desember 2026."],
};

export const EXAMPLE_ASSISTANT_DATA = buildAssistantContext(EXAMPLE_ASSISTANT_INPUT);

/** An answer to it with nothing wrong. */
export const EXAMPLE_ASSISTANT_OUTPUT: AssistantOutput = {
  kind: "answer",
  answer: { text: "RDSC bisa kurang sesuai dengan Dana Nikah, karena tujuannya jatuh pada 31 Desember 2027 dan penurunan terdalamnya pernah 31,2%.", refs: ["f7", "f9"] },
  facts: [
    { text: "RDSC bernilai Rp1.250.000 atau 25% dari portofoliomu.", refs: ["f2", "f3"] },
    { text: "Kepemilikan ini sedang rugi Rp187.500,5.", refs: ["f4"] },
    { text: "Dalam 1 tahun, RDSC turun 8,25%, sedangkan RDOC naik 5,4%.", refs: ["f5", "f6"] },
    { text: "Di catatanmu, RDSC mau dipegang minimal 5 tahun.", refs: ["j1"] },
  ],
  inferences: [{ text: "Waktu sampai tujuan itu lebih pendek dari rencana di catatanmu, jadi ruang untuk pulih dari penurunan bisa tidak cukup.", refs: ["f9", "j1"] }],
  assumptions: [{ text: "Tanggal tujuan tidak berubah, dan Rp750.000 yang kamu sebut belum masuk hitungan.", refs: [] }],
  missing: ["Rencana cadangan kalau dananya belum cukup pada tanggal itu."],
  watchFor: [{ text: "Tujuannya dimajukan, atau penurunannya melewati 31,2%.", refs: ["f7"] }],
  followUps: ["Apa dampaknya kalau pasar turun 20%?"],
};

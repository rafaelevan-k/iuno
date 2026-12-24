import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { addDays } from "../internal/calendar.js";
import { AGGRESSIVE_RISK_LEVEL, BEHAVIOR_RULES, BEHAVIOR_SIGNAL_TYPES, confidenceLevelOf, CONSIDERATION_PAUSE_HOURS, detectBehavior, judgeEvidence, leaveOut, type BehaviorData, type BehaviorSignalType } from "./index.js";

const TODAY = "2026-12-20";
const daysAgo = (days: number) => addDays(TODAY, -days);
const at = (date: string) => `${date}T03:00:00.000Z`;

type Trade = BehaviorData["trades"][number];
const trade = (id: string, days: number, changes: Partial<Trade> = {}): Trade => ({
  id, instrumentId: "saham", side: "buy", quantityMicros: 100_000_000n, grossMinor: 10_000_000n, date: daysAgo(days), occurredAt: at(daysAgo(days)), recommendationId: null, ...changes,
});
/** One price a week for three years; `priceAt` gets how many days ago it was. */
const prices = (priceAt: (days: number) => number) =>
  Array.from({ length: 157 }, (_, week) => (156 - week) * 7).map((days) => ({ date: daysAgo(days), unitPrice: BigInt(Math.round(priceAt(days) * 1e8)) }));
const note = (id: string, days: number, changes: Partial<NonNullable<BehaviorData["journal"]>[number]> = {}) => ({ id, instrumentId: "saham", transactionId: null, date: daysAgo(days), emotion: "missing_out", ...changes });

const data = (changes: Partial<BehaviorData> = {}): BehaviorData => ({
  today: TODAY,
  trades: [],
  unitActions: [],
  instruments: new Map([
    ["saham", { assetClass: "equity", riskLevel: 7 }],
    ["dana", { assetClass: "equity_fund", riskLevel: 5 }],
    ["pasar-uang", { assetClass: "money_market_fund", riskLevel: 1 }],
    ["tanpa-data", { assetClass: "equity", riskLevel: null }],
  ]),
  prices: new Map(),
  journal: [],
  decisions: [],
  deposits: [],
  baseline: null,
  assessment: null,
  ...changes,
});
const find = (type: BehaviorSignalType, changes: Partial<BehaviorData>, leftOut: readonly string[] = []) => detectBehavior(data(changes), { [type]: new Set(leftOut) }).get(type);
const keysOf = (found: ReturnType<typeof find>) => found?.evidence.map(({ key }) => key);

it("finds nothing where nothing happened", () => {
  expect(detectBehavior(data()).size).toBe(0);
  expect(detectBehavior(data({ journal: null })).size).toBe(0);
});

describe("fomo", () => {
  // Doubles in the 40 days before the first purchase, and again before the second one.
  const rising = new Map([["saham", prices((days) => 1000 * 1.02 ** ((1100 - days) / 7 * 3))]]);
  const flat = new Map([["saham", prices(() => 1000)]]);
  const trades = [trade("satu", 80), trade("dua", 20)];
  const journal = [note("catatan-satu", 80, { transactionId: "satu" }), note("catatan-dua", 21, { emotion: "rushed" })];

  it("is found when purchases after a sharp rise come with a hurry", () => {
    const found = find("fomo", { trades, journal, prices: rising });
    expect(found).toMatchObject({ considered: 2, confidence: 0.7 });
    expect(found?.evidence).toEqual([
      { key: "transaction:satu", kind: "purchase_after_rise", transactionId: "satu", instrumentId: "saham", date: daysAgo(80), risePercent: expect.stringMatching(/^2\d\.\d+$/), journalEntryId: "catatan-satu", recommendationId: null },
      { key: "transaction:dua", kind: "purchase_after_rise", transactionId: "dua", instrumentId: "saham", date: daysAgo(20), risePercent: expect.any(String), journalEntryId: "catatan-dua", recommendationId: null },
    ]);
    // What somebody felt is encrypted in the journal, and must not be repeated here.
    expect(JSON.stringify(found)).not.toMatch(/missing_out|rushed/);
  });

  it("also takes the feeling from the decision about a recommendation", () => {
    const accepted = trades.map((purchase) => ({ ...purchase, recommendationId: `saran-${purchase.id}` }));
    const decisions = accepted.map(({ recommendationId }) => ({ recommendationId, emotion: "excited" }));
    expect(find("fomo", { trades: accepted, decisions, journal: null, prices: rising })?.evidence).toMatchObject([{ recommendationId: accepted[0]!.recommendationId, journalEntryId: null }, { recommendationId: accepted[1]!.recommendationId }]);
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["the price did not move", { trades, journal, prices: flat }],
    ["nobody was in a hurry", { trades, journal: journal.map((entry) => ({ ...entry, emotion: "calm" })), prices: rising }],
    ["no feeling was noted", { trades, journal: journal.map((entry) => ({ ...entry, emotion: null })), prices: rising }],
    ["the notes are about something else", { trades, journal: journal.map((entry) => ({ ...entry, instrumentId: "dana", transactionId: null })), prices: rising }],
    ["the notes were written long after", { trades, journal: [note("a", 70), note("b", 10)], prices: rising }],
    ["they are sales", { trades: [trade("awal", 170, { quantityMicros: 200_000_000n }), ...trades.map((sale) => ({ ...sale, side: "sell" as const }))], journal, prices: rising }],
    ["they were too long ago", { trades: [trade("satu", 200), trade("dua", 190)], journal: [note("a", 200), note("b", 190)], prices: rising }],
  ])("is not found when %s", (_name, changes) => {
    expect(find("fomo", changes)).toBeUndefined();
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["one purchase", { trades: [trades[0]!], journal, prices: rising }],
    ["one of two in a hurry", { trades, journal: [journal[0]!], prices: rising }],
    ["no prices", { trades, journal }],
    ["prices that stopped long before", { trades, journal, prices: new Map([["saham", rising.get("saham")!.filter(({ date }) => date < daysAgo(95))]]) }],
    ["one order that was filled in two parts", { trades: [trade("satu", 80), trade("satu-b", 80)], journal: [note("a", 80)], prices: rising }],
  ])("says nothing with too little evidence: %s", (_name, changes) => {
    expect(find("fomo", changes)).toBeUndefined();
  });

  it("finds the note at any part of an order", () => {
    const parts = [trade("satu", 80), trade("satu-b", 80), trade("dua", 20)];
    expect(keysOf(find("fomo", { trades: parts, journal: [note("a", 60, { transactionId: "satu-b" }), note("b", 20)], prices: rising }))).toEqual(["transaction:satu", "transaction:dua"]);
  });

  it("does not come back with the evidence that the user corrected", () => {
    expect(find("fomo", { trades, journal, prices: rising }, ["transaction:satu"])).toBeUndefined();
    const more = { trades: [...trades, trade("tiga", 5)], journal: [...journal, note("c", 5)], prices: rising };
    expect(find("fomo", more, ["transaction:satu"])).toMatchObject({ considered: 2, evidence: [{ transactionId: "dua" }, { transactionId: "tiga" }] });
  });

  it("is surer the more often it happens", () => {
    const calm = Array.from({ length: 8 }, (_, index) => trade(`tenang-${index}`, 150 - index * 8));
    const rarely = find("fomo", { trades: [...calm, ...trades], journal: [note("a", 80, { transactionId: "satu" }), note("b", 20, { transactionId: "dua" })], prices: rising });
    expect(rarely).toMatchObject({ considered: 10, confidence: 0.54 });
    const always = Array.from({ length: 6 }, (_, index) => trade(`cepat-${index}`, 150 - index * 20));
    expect(find("fomo", { trades: always, journal: always.map(({ id }) => note(id, 0, { transactionId: id })), prices: rising })?.confidence).toBe(0.9);
  });
});

describe("loss aversion", () => {
  const LOSS = { side: "sell", grossMinor: 9_000_000n } as const;
  const trades = [
    trade("lama", 200, { instrumentId: "dana" }),
    trade("beli-1", 120), trade("jual-1", 110, LOSS),
    trade("beli-2", 60), trade("jual-2", 30, LOSS),
  ];

  it("is found when losses are sold quickly and something is held without a thesis", () => {
    const found = find("loss_aversion", { trades });
    expect(found).toEqual({
      considered: 2, confidence: 0.7,
      evidence: [
        { key: "transaction:jual-1", kind: "quick_loss_sale", transactionId: "jual-1", instrumentId: "saham", date: daysAgo(110), heldDays: 10, lossPercent: "10" },
        { key: "transaction:jual-2", kind: "quick_loss_sale", transactionId: "jual-2", instrumentId: "saham", date: daysAgo(30), heldDays: 30, lossPercent: "10" },
        { key: "holding:dana", kind: "holding_without_thesis", instrumentId: "dana", heldSince: daysAgo(200) },
      ],
    });
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["the sales made a profit", { trades: trades.map((sale) => sale.side === "sell" ? { ...sale, grossMinor: 11_000_000n } : sale) }],
    ["only the fee was lost", { trades: trades.map((sale) => sale.side === "sell" ? { ...sale, grossMinor: 10_000_000n, feeMinor: 100_000n } : sale) }],
    ["the losses were held for longer", { trades: trades.map((purchase) => purchase.id === "beli-1" || purchase.id === "beli-2" ? { ...trade(purchase.id, purchase.id === "beli-1" ? 190 : 180) } : purchase).sort((one, other) => one.date < other.date ? -1 : 1) }],
    ["the holding has a thesis", { trades, journal: [note("tesis", 5, { instrumentId: "dana", emotion: null })] }],
    ["the thesis is noted at the purchase", { trades, journal: [note("tesis", 5, { instrumentId: null, transactionId: "lama", emotion: null })] }],
    ["the holding is money in the money market", { trades: trades.map((purchase) => purchase.id === "lama" ? { ...purchase, instrumentId: "pasar-uang" } : purchase) }],
    ["nothing is held any more", { trades: trades.slice(1) }],
    ["the holding is new", { trades: [...trades.slice(1), trade("lama", 20, { instrumentId: "dana" })] }],
    ["there is no journal", { trades, journal: null }],
    ["most sales are different", { trades: [trade("banyak", 300, { instrumentId: "dana", quantityMicros: 900_000_000n, grossMinor: 90_000_000n }), ...[1, 2, 3, 4, 5].map((part) => trade(`untung-${part}`, 200 - part, { instrumentId: "dana", side: "sell", grossMinor: 12_000_000n })), ...trades.slice(1)] }],
  ])("is not found when %s", (_name, changes) => {
    expect(find("loss_aversion", changes)).toBeUndefined();
  });

  it("says nothing about a single quick sale", () => {
    expect(find("loss_aversion", { trades: trades.slice(0, 3) })).toBeUndefined();
  });

  it("does not come back with the evidence that the user corrected", () => {
    expect(find("loss_aversion", { trades }, ["transaction:jual-1"])).toBeUndefined();
    expect(find("loss_aversion", { trades }, ["holding:dana"])).toBeUndefined();
    expect(find("loss_aversion", { trades }, ["transaction:sesuatu"])).toBeDefined();
  });
});

describe("recency bias", () => {
  // Falls for years and turns 90 days before today; the first trade is after the turn.
  const turned = new Map([["saham", prices((days) => days > 60 ? 1000 + days : 1060 + (60 - days) * 9)]]);
  const steady = new Map([["saham", prices((days) => 5000 - days)]]);
  const trades = [trade("satu", 30), trade("dua", 20), trade("tiga", 10)];

  it("is found when purchases follow the last months against the longer view", () => {
    const found = find("recency_bias", { trades, prices: turned });
    expect(found).toMatchObject({ considered: 3, confidence: 0.7 });
    expect(found?.evidence[2]).toEqual({ key: "transaction:tiga", kind: "recent_trend_trade", transactionId: "tiga", instrumentId: "saham", date: daysAgo(10), side: "buy", recentPercent: expect.stringMatching(/^\d+\.\d+$/), earlierPercent: expect.stringMatching(/^-\d+\.\d+$/) });
  });

  it("is found for sales after a fall as well", () => {
    const fell = new Map([["saham", prices((days) => days > 60 ? 3000 - days : 2940 - (60 - days) * 10)]]);
    const sales = [trade("awal", 300, { quantityMicros: 900_000_000n }), ...trades.map((sale) => ({ ...sale, side: "sell" as const }))];
    expect(find("recency_bias", { trades: sales, prices: fell })?.evidence).toMatchObject([{ side: "sell" }, { side: "sell" }, { side: "sell" }]);
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["the longer view says the same", { trades, prices: new Map([["saham", prices((days) => 3000 - days * 2)]]) }],
    ["the price hardly moved lately", { trades, prices: steady }],
    ["somebody bought after a fall", { trades, prices: new Map([["saham", prices((days) => days > 60 ? 3000 - days : 2940 - (60 - days) * 10)]]) }],
    ["most trades are different", { trades: [...[200, 190, 180].map((days) => trade(`dulu-${days}`, days)), ...trades], prices: turned }],
  ])("is not found when %s", (_name, changes) => {
    expect(find("recency_bias", changes)).toBeUndefined();
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["two trades", { trades: trades.slice(0, 2), prices: turned }],
    ["prices of only half a year", { trades, prices: new Map([["saham", turned.get("saham")!.filter(({ date }) => date > daysAgo(180))]]) }],
  ])("says nothing with too little evidence: %s", (_name, changes) => {
    expect(find("recency_bias", changes)).toBeUndefined();
  });

  it("does not come back with the evidence that the user corrected", () => {
    expect(find("recency_bias", { trades, prices: turned }, ["transaction:dua"])).toBeUndefined();
  });
});

describe("risk drift", () => {
  const assessment = { since: new Date(at(daysAgo(100))), maxInstrumentRiskLevel: 4 };
  const trades = [trade("satu", 90), trade("dua", 50, { instrumentId: "dana" })];

  it("is found when purchases are riskier than the profile", () => {
    expect(find("risk_drift", { trades, assessment })).toEqual({
      considered: 2, confidence: 0.7,
      evidence: [
        { key: "transaction:satu", kind: "purchase_above_risk_limit", transactionId: "satu", instrumentId: "saham", date: daysAgo(90), riskLevel: 7, limit: 4 },
        { key: "transaction:dua", kind: "purchase_above_risk_limit", transactionId: "dua", instrumentId: "dana", date: daysAgo(50), riskLevel: 5, limit: 4 },
      ],
    });
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["the profile allows them", { trades, assessment: { ...assessment, maxInstrumentRiskLevel: 7 } }],
    ["one is exactly at the limit", { trades, assessment: { ...assessment, maxInstrumentRiskLevel: 5 } }],
    ["the profile was assessed afterwards", { trades, assessment: { ...assessment, since: new Date(at(daysAgo(40))) } }],
    ["they are sales", { trades: [trade("awal", 150), ...[trade("satu", 90, { side: "sell", quantityMicros: 1n }), trade("dua", 50, { side: "sell", quantityMicros: 1n })]], assessment }],
    ["they were too long ago", { trades: [trade("satu", 200), trade("dua", 190)], assessment: { ...assessment, since: new Date(at(daysAgo(300))) } }],
  ])("is not found when %s", (_name, changes) => {
    expect(find("risk_drift", changes)).toBeUndefined();
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["one purchase", { trades: [trades[0]!], assessment }],
    ["no profile", { trades }],
    ["an unknown risk level", { trades: trades.map((purchase) => ({ ...purchase, instrumentId: "tanpa-data" })), assessment }],
  ])("says nothing with too little evidence: %s", (_name, changes) => {
    expect(find("risk_drift", changes)).toBeUndefined();
  });

  it("does not come back with the evidence that the user corrected", () => {
    expect(find("risk_drift", { trades, assessment }, ["transaction:satu"])).toBeUndefined();
  });
});

describe("budget drift", () => {
  const deposit = (date: string, amountMinor: bigint) => ({ date, occurredAt: at(date), amountMinor });
  const baseline = { since: new Date(at("2026-08-01")), budgetMinor: 20_000_000n, remainingCashMinor: 50_000_000n };
  const deposits = [deposit("2026-10-05", 20_000_000n), deposit("2026-11-05", 15_000_000n), deposit("2026-11-20", 15_000_000n), deposit("2026-12-05", 60_000_000n)];

  it("is found when more is put in than the budget allows", () => {
    expect(find("budget_drift", { deposits, baseline })).toEqual({
      considered: 3, confidence: 0.7333,
      evidence: [
        { key: "month:2026-11", kind: "month_over_budget", month: "2026-11", deposited: "300000", budget: "200000", exceedsRemainingCash: false },
        { key: "month:2026-12", kind: "month_over_budget", month: "2026-12", deposited: "600000", budget: "200000", exceedsRemainingCash: true },
      ],
    });
  });

  it("counts money that is not left over, even within the budget", () => {
    const tight = { ...baseline, remainingCashMinor: 10_000_000n };
    expect(find("budget_drift", { deposits: deposits.slice(0, 2), baseline: tight })?.evidence).toMatchObject([{ month: "2026-10", exceedsRemainingCash: true }, { month: "2026-11", exceedsRemainingCash: true }]);
    expect(find("budget_drift", { deposits: [], baseline: { ...baseline, budgetMinor: 0n, remainingCashMinor: -5n } })).toBeUndefined();
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["the budget is larger", { deposits, baseline: { ...baseline, budgetMinor: 60_000_000n, remainingCashMinor: 70_000_000n } }],
    ["it is only a little more", { deposits: [deposit("2026-11-05", 22_000_000n), deposit("2026-12-05", 22_000_000n)], baseline }],
    ["it was taken out again", { deposits: [...deposits, deposit("2026-11-21", -10_000_000n)], baseline }],
    ["the finances were confirmed afterwards", { deposits, baseline: { ...baseline, since: new Date(at("2026-12-01")) } }],
    ["it was too long ago", { deposits: [deposit("2026-08-05", 60_000_000n), deposit("2026-09-05", 60_000_000n)], baseline }],
  ])("is not found when %s", (_name, changes) => {
    expect(find("budget_drift", changes)).toBeUndefined();
  });

  it.each<[string, Partial<BehaviorData>]>([
    ["one month", { deposits: deposits.slice(-1), baseline }],
    ["no budget", { deposits }],
  ])("says nothing with too little evidence: %s", (_name, changes) => {
    expect(find("budget_drift", changes)).toBeUndefined();
  });

  it("does not come back with the evidence that the user corrected", () => {
    expect(find("budget_drift", { deposits, baseline }, ["month:2026-11"])).toBeUndefined();
  });

  it("looks at the months across the turn of the year", () => {
    const winter = { today: "2027-01-10", deposits: [deposit("2026-11-05", 60_000_000n), deposit("2027-01-05", 60_000_000n)], baseline };
    expect(keysOf(find("budget_drift", winter))).toEqual(["month:2026-11", "month:2027-01"]);
  });
});

describe("corrections", () => {
  it("only leaves something out of the signal that it was said about", () => {
    const assessment = { since: new Date(at(daysAgo(100))), maxInstrumentRiskLevel: 4 };
    const trades = [trade("satu", 90), trade("dua", 50)];
    expect(detectBehavior(data({ trades, assessment }), { fomo: new Set(["transaction:satu"]) }).has("risk_drift")).toBe(true);
  });

  it("judges what is left at once as the next look at everything would", () => {
    const trades = [trade("lama", 200, { instrumentId: "dana" }), trade("lama-juga", 190, { instrumentId: "tanpa-data" }), ...[120, 80, 40].flatMap((days) => [trade(`beli-${days}`, days), trade(`jual-${days}`, days - 5, { side: "sell", grossMinor: 9_000_000n })])];
    const found = find("loss_aversion", { trades })!;
    for (const key of ["transaction:jual-80", "holding:dana"]) {
      const left = leaveOut({ ...found, leftOut: [] }, new Set([key]));
      const again = find("loss_aversion", { trades }, [key]);
      expect(judgeEvidence("loss_aversion", left)).toBe(again?.confidence ?? null);
      expect(left.leftOut).toMatchObject([{ key }]);
      if (again) expect({ evidence: left.evidence, considered: left.considered }).toEqual({ evidence: again.evidence, considered: again.considered });
      // The next correction replaces this one, so what is not named any more counts again.
      const back = leaveOut(left, new Set());
      expect({ ...back, evidence: new Set(back.evidence) }).toEqual({ evidence: new Set(found.evidence), considered: found.considered, leftOut: [] });
    }
  });
});

describe("docs/behavior.md", () => {
  const document = readFileSync(new URL("../../../../docs/behavior.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const rowsOf = (title: string) => new Map([...document.split(`\n## ${title}\n`)[1]!.split("\n## ")[0]!.matchAll(/^\| `(\w+)` \| (.*) \|$/gm)].map(([, type, cells]) => [type, cells!]));

  it("explains every signal with the numbers that are used", () => {
    const rules = rowsOf("Apa yang dicari");
    expect([...rules.keys()]).toEqual([...BEHAVIOR_SIGNAL_TYPES]);
    const { fomo, loss_aversion: losses, recency_bias: recency, risk_drift: risk, budget_drift: budget } = BEHAVIOR_RULES;
    expect(rules.get("fomo")).toMatch(new RegExp(`${fomo.sharpRisePercent}% dalam ${fomo.riseDays} hari.*${fomo.minimumEvidence} pembelian \\| ${fomo.windowDays} hari$`));
    expect(rules.get("loss_aversion")).toMatch(new RegExp(`${losses.lossPercent}% atau lebih dalam ${losses.quickSaleDays} hari.*${losses.holdingDays} hari.*${losses.minimumQuickSales} penjualan, paling sedikit 1 dari ${losses.oneInSales} penjualanmu, dan ${losses.minimumHoldings} kepemilikan \\| ${losses.windowDays} hari$`));
    expect(rules.get("recency_bias")).toMatch(new RegExp(`${recency.recentDays} hari terakhir \\(${recency.movePercent}%.*${recency.minimumEvidence} jual beli, dan paling sedikit ${recency.minimumSharePercent}%.*\\| ${recency.windowDays} hari$`));
    expect(rules.get("risk_drift")).toMatch(new RegExp(`${risk.minimumEvidence} pembelian \\| ${risk.windowDays} hari$`));
    expect(rules.get("budget_drift")).toMatch(new RegExp(`${100 + budget.tolerancePercent}% budgetmu.*${budget.minimumEvidence} bulan \\| ${budget.months} bulan terakhir$`));
  });

  it("says what each of them changes", () => {
    const effects = rowsOf("Pengaruhnya");
    expect([...effects.keys()]).toEqual([...BEHAVIOR_SIGNAL_TYPES]);
    expect(effects.get("fomo")).toContain(`${CONSIDERATION_PAUSE_HOURS} jam`);
    expect(effects.get("risk_drift")).toContain(`tingkat risiko ${AGGRESSIVE_RISK_LEVEL} ke atas`);
  });
});

it("names three levels of confidence", () => {
  expect([0.5, 0.6499, 0.65, 0.7999, 0.8, 0.9].map(confidenceLevelOf)).toEqual(["low", "low", "medium", "medium", "high", "high"]);
});

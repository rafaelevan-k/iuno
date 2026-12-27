import { RecommendationActionSchema, RecommendationFactTypeSchema, ScoreGapSchema, ScoreMeasureSchema, type CandidateScore, type ExplanationFallback, type Recommendation, type RecommendationAction, type RecommendationFact } from "@iuno/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { formatDateTime } from "@/lib/format";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { scenarios } from "@/test/handlers";
import { makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { ACTIONS } from "./actions";
import { FACTS, formatFact } from "./fact-labels";
import RecommendationPage from "./recommendation-detail";
import { labelOf, SCORE_GAPS } from "./score-labels";

const id = (number: number) => `00000000-0000-4000-8000-0000000007${String(number).padStart(2, "0")}`;
const asOf = "2026-12-23T10:00:00.000Z";
const makeFact = (number: number, type: RecommendationFact["type"], value: string, unit: RecommendationFact["unit"], about: Partial<RecommendationFact> = {}): RecommendationFact =>
  ({ id: id(number), type, value, unit, instrumentId: null, subject: null, asOf, receivedAt: asOf, formulaVersion: "decision-v1", source: null, ...about });

const FUND = { id: id(1), assetClass: "bond_fund", symbol: null, name: "Obligasi Prima" } as const;
const STOCK = { id: id(2), assetClass: "equity", symbol: "BBCA", name: "Bank Contoh" } as const;
const OTHER = { id: id(3), assetClass: "bond_fund", symbol: null, name: "Obligasi Kedua" } as const;
const RISKY = { id: id(4), assetClass: "equity_fund", symbol: null, name: "Saham Agresif" } as const;

const facts = [
  makeFact(11, "purchase_amount", "160000", "idr", { instrumentId: FUND.id, formulaVersion: "allocation-v1" }),
  makeFact(12, "unit_price", "1523.4567", "idr", { instrumentId: FUND.id, source: "eodhd", formulaVersion: "snapshot-v1" }),
  makeFact(13, "asset_class_share", "12.5", "percent", { subject: "bond_fund" }),
  makeFact(14, "asset_class_target", "80", "percent", { subject: "bond_fund" }),
  makeFact(15, "score", "72.5432", null, { instrumentId: FUND.id, formulaVersion: "score-v1" }),
  makeFact(16, "volatility_3y", "4.25", "percent_per_year", { instrumentId: FUND.id, source: "manual", formulaVersion: "metrics-v1" }),
];

const score = (rank: number, total: string): CandidateScore => ({
  total, kind: "bond_fund", rank, completeness: "80", confidence: "medium",
  components: [
    { component: "riskFit", weight: 20, score: "68.75", completeness: 100, measures: [
      { measure: "risk_margin", weight: 50, value: "1", score: "75", factId: null, gap: null },
      { measure: "volatility_3y", weight: 50, value: "4.25", score: "62.5", factId: rank === 1 ? id(16) : null, gap: null },
    ] },
    { component: "quality", weight: 15, score: null, completeness: 0, measures: [{ measure: "excess_return_3y", weight: 100, value: null, score: null, factId: null, gap: "unknown_benchmark" }] },
  ],
});

const purchase: Partial<Recommendation> = {
  action: "CONSIDER_BUY",
  summary: "Pertimbangkan membeli Obligasi Prima dan Bank Contoh senilai Rp1.120.000.",
  request: { goal: { id: id(9), name: "Rumah" }, amount: "2000000", confirmedFreeCash: "3000000", horizonMonths: 40, assetClasses: ["bond_fund", "equity"], constraints: { instrumentIds: null, excludedInstrumentIds: [id(8)], maxRiskLevel: 5, committedPurchases: "50000" } },
  investableCash: "2000000", remainingCash: "850000.50",
  purchases: [
    { instrument: FUND, quantity: "105.0243", unitPrice: "1523.4567", amount: "160000", priceBuffer: "0", fee: "0", total: "160000", minimumOrder: "10000", lotSize: "0.0001", limitedBy: "asset_class_exposure" },
    { instrument: STOCK, quantity: "200", unitPrice: "4800", amount: "960000", priceBuffer: "28800", fee: "1199.50", total: "989999.50", minimumOrder: "480000", lotSize: "100", limitedBy: "cash" },
  ],
  reasons: [{ code: "purchase", text: "Obligasi Prima: perkiraan 105,0243 unit.", factIds: [id(11), id(12), id(13), id(14)] }, { code: "nothing", text: "Alasan tanpa angka.", factIds: [] }],
  risks: [{ code: "bond_fund", text: "Reksa dana obligasi bisa turun.", factIds: [] }],
  assumptions: [{ code: "needed_by", text: "Uangnya baru dibutuhkan pada 2030.", factIds: [] }],
  alternatives: [{ instrument: OTHER, text: "Obligasi Kedua juga lolos semua batasmu.", factIds: [] }],
  confidence: { level: "medium", reasons: [{ code: "score_incomplete", text: "Sebagian data tidak ada.", factIds: [] }] },
  reviewOn: shiftDate(30), freshUntil: `${shiftDate(3)}T10:00:00.000Z`, pricesFrom: { oldest: "2026-12-20T10:00:00.000Z", newest: asOf },
  candidates: [
    { instrument: OTHER, eligible: true, reasons: [], terms: { minimumPurchase: "100000", lotSize: "0.0001", price: { unitPrice: "1023.4567", asOf, source: "manual" } }, score: score(2, "61") },
    { instrument: RISKY, eligible: false, score: null, terms: { minimumPurchase: null, lotSize: "100", price: null }, reasons: [{ code: "risk_above_limit", actual: "7", limit: "5", text: "Tingkat risikonya 7, di atas batasmu 5." }, { code: "no_price", actual: "none", limit: null, text: "Harganya belum ada." }] },
    { instrument: FUND, eligible: true, reasons: [], terms: { minimumPurchase: "10000", lotSize: "0.0001", price: { unitPrice: "1523.4567", asOf, source: "manual" } }, score: score(1, "72.5432") },
  ],
  facts,
  versions: { model: null, prompt: null, answer: null, validator: null, policy: "policy-v1", formula: "decision-v1+score-v1", schema: "recommendation-v1", snapshot: "snapshot-v1" },
  disclaimer: { version: "1", text: "Iuno bukan penasihat investasi." },
};

const section = (name: string) => screen.getByRole("region", { name });
/** The value next to its name, in a list of facts. */
const valueOf = (list: HTMLElement, term: string) => within(list).getByText(term, { selector: "dt, dt > button" }).closest("dt")!.nextElementSibling!.textContent!.replace(/\s/g, " ");

async function open(overrides: Partial<Recommendation>) {
  server.use(...recommendationHandlers({ recommendations: [makeRecommendation({ reviewOn: shiftDate(90), ...overrides })] }).handlers);
  const view = renderPage(<RecommendationPage id={RECOMMENDATION_ID} />);
  await screen.findByRole("heading", { level: 1 });
  return { user: userEvent.setup(), ...view };
}

describe("a recommendation", () => {
  it.each<[RecommendationAction, Partial<Recommendation>]>([
    ["CONSIDER_BUY", purchase],
    ["ACCUMULATE_CASH", { summary: "Kumpulkan uang dulu.", saving: { purpose: "purchase", instrument: STOCK, requiredAmount: "480000", missingAmount: "280000", months: 2 } }],
    ["HOLD", {}],
    ["WATCH", { summary: "Jangan membeli dulu." }],
    ["REVIEW", { summary: "Jangan menambah dulu." }],
    ["INSUFFICIENT_DATA", { summary: "Datanya belum cukup.", confidence: { level: "low", reasons: [{ code: "candidates_unjudged", text: "Belum ada yang bisa dinilai.", factIds: [] }] } }],
  ])("shows %s as a result of its own", async (action, overrides) => {
    const { container } = await open({ ...overrides, action });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(overrides.summary ?? "Tidak perlu membeli apa pun sekarang. Simpan uang ini.");
    expect(screen.getByText(ACTIONS[action].label)).toBeVisible();
    expect(screen.getByText(ACTIONS[action].meaning)).toBeVisible();
    const plan = section("Rencana uangmu");
    expect(within(plan).queryAllByRole("listitem")).toHaveLength(action === "CONSIDER_BUY" ? 2 : 0);
    expect(within(plan).getByText(/^(Iuno bukan penasihat investasi|Bukan nasihat keuangan)\.$/)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Hasil ini mungkin sudah usang")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("knows every action", () => expect(Object.keys(ACTIONS).sort()).toEqual([...RecommendationActionSchema.options].sort()));

  it("says what to buy, what it costs, and what is left, to the last sen", async () => {
    await open(purchase);
    const plan = section("Rencana uangmu");
    expect([valueOf(plan, "Kamu ajukan"), valueOf(plan, "Bisa diinvestasikan"), valueOf(plan, "Dipakai membeli"), valueOf(plan, "Sisa kas")]).toEqual(["Rp 2.000.000", "Rp 2.000.000", "Rp 1.149.999,50", "Rp 850.000,50"]);
    const [fund, stock] = within(plan).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    expect(within(fund).getByRole("link", { name: "Obligasi Prima" })).toHaveAttribute("href", `/explore/${FUND.id}`);
    expect([valueOf(fund, "Nominal"), valueOf(fund, "Perkiraan unit"), valueOf(fund, "NAB per unit"), valueOf(fund, "Biaya")]).toEqual(["Rp 160.000", "105,0243 unit", "Rp 1.523,4567", "Rp 0"]);
    // Nothing on top of the amount, so nothing else to have ready.
    for (const term of ["Cadangan harga", "Siapkan paling banyak"]) expect(within(fund).queryByText(term)).toBeNull();
    expect([valueOf(stock, "Unit"), valueOf(stock, "Harga per unit"), valueOf(stock, "Biaya"), valueOf(stock, "Cadangan harga"), valueOf(stock, "Siapkan paling banyak")]).toEqual(["200 unit", "Rp 4.800", "Rp 1.199,50", "Rp 28.800", "Rp 989.999,50"]);
    expect(within(stock).getByText("2 lot")).toBeVisible();
  });

  it("says how much has to be saved, also when the time is unknown", async () => {
    await open({ action: "ACCUMULATE_CASH", saving: { purpose: "emergency_fund", instrument: null, requiredAmount: "5000000", missingAmount: "3000000", months: null } });
    const plan = section("Rencana uangmu");
    expect(within(plan).getByRole("heading", { name: "Untuk dana darurat" })).toBeVisible();
    expect([valueOf(plan, "Harus tersedia"), valueOf(plan, "Masih kurang"), valueOf(plan, "Perkiraan waktu")]).toEqual(["Rp 5.000.000", "Rp 3.000.000", "Belum bisa diperkirakan"]);
  });

  it("opens a claim to the value, formula, source, and time of every fact behind it", async () => {
    const { user, container } = await open(purchase);
    const [claim, bare] = within(section("Alasan")).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    const summary = within(claim).getByText("Lihat 4 angka di baliknya");
    expect(within(claim).getByText(/^Harga per unit/)).not.toBeVisible();
    await user.click(summary);
    const rows = within(claim).getAllByRole("listitem").map((row) => row.textContent.replace(/\s/g, " "));
    expect(rows).toEqual([
      "Nominal pembelian, Obligasi PrimaRp 160.000Rumus: Bagian uang yang paling mendekatkan portofolio ke target tanpa melewati batasmu. Versi allocation-v1.Sumber: Hitungan Iuno, 23 Des 2026, 17.00 WIB",
      "Harga per unit, Obligasi PrimaRp 1.523,4567Sumber: harga dari eodhd, 23 Des 2026, 17.00 WIB",
      "Porsi sekarang, Reksa dana obligasi12,5%Rumus: Nilai kelas aset ini ÷ nilai seluruh portofolio. Versi decision-v1.Sumber: Hitungan Iuno, 23 Des 2026, 17.00 WIB",
      "Target porsi, Reksa dana obligasi80%Rumus: Target alokasi tujuanmu. Selama dana darurat belum penuh, seluruhnya pasar uang. Versi decision-v1.Sumber: Hitungan Iuno, 23 Des 2026, 17.00 WIB",
    ]);
    expect(within(bare).queryByText(/angka di baliknya/)).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("shows the points per part of a score, what is unknown, and the best first", async () => {
    const { user, container } = await open(purchase);
    const candidates = section("Kandidat yang diperiksa");
    const list = within(candidates).getByRole("list", { name: "Kandidat yang lolos" });
    expect(within(list).getAllByRole("link").map((link) => link.textContent)).toEqual(["Obligasi Prima", "Obligasi Kedua"]);
    expect(within(list).getByText("72,54 dari 100")).toBeVisible();
    expect(within(list).getByText("Peringkat 1 dari 2 reksa dana obligasi")).toBeVisible();
    await user.click(within(list).getByText("Rincian skor Obligasi Prima"));
    const [risk, quality] = [/^Kecocokan dengan batas risiko/, /^Kualitas/].map<HTMLLIElement>((name) => within(list).getAllByText(name)[0]!.closest("li")!) as [HTMLLIElement, HTMLLIElement];
    expect(risk).toHaveTextContent("bobot 20%");
    expect(risk).toHaveTextContent("68,75 dari 100");
    expect(risk).toHaveTextContent("Jarak dari batas risikomu: 1 tingkat75 poin");
    expect(risk).toHaveTextContent("Naik turun harga, 3 tahun: 4,25% per tahun62,5 poin");
    expect(quality).toHaveTextContent("Tidak ada data");
    expect(quality).toHaveTextContent("Selisih dengan tolok ukur, 3 tahun: Tolok ukurnya belum ada di katalogtanpa poin");
    await user.click(within(risk).getByText("Lihat 1 angka di baliknya"));
    expect(within(risk).getByText(/harga dari manual/)).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it("shows every reason why a candidate was ruled out", async () => {
    const { user } = await open(purchase);
    const candidates = section("Kandidat yang diperiksa");
    await user.click(within(candidates).getByText("1 kandidat tidak lolos"));
    const rejected = within(candidates).getByRole("list", { name: "Kandidat yang tidak lolos" });
    expect(within(rejected).getByRole("link", { name: "Saham Agresif" })).toBeVisible();
    expect(rejected).toHaveTextContent("Tingkat risikonya 7, di atas batasmu 5.");
    expect(rejected).toHaveTextContent("Harganya belum ada.");
  });

  it("tells of every candidate what the smallest purchase takes, and how old its price is", async () => {
    const { user } = await open(purchase);
    const candidates = section("Kandidat yang diperiksa");
    const [first] = within(candidates).getAllByText(/^Pembelian terkecil/);
    expect(first).toHaveTextContent("Pembelian terkecil Rp 10.000, kelipatan 0,0001 unit. Harga Rp 1.523,4567 per");
    expect(first).toHaveTextContent(formatDateTime(asOf)!);
    await user.click(within(candidates).getByText("1 kandidat tidak lolos"));
    expect(within(candidates).getByRole("list", { name: "Kandidat yang tidak lolos" })).toHaveTextContent("Pembelian terkecil belum diketahui, kelipatan 100 unit. Harga belum ada.");
  });

  it("opens the reasons by itself when data is missing, because completing it is the way forward", async () => {
    await open({ ...purchase, action: "INSUFFICIENT_DATA", candidates: [purchase.candidates![1]!] });
    expect(within(section("Kandidat yang diperiksa")).getByText("Harganya belum ada.")).toBeVisible();
  });

  it("says when nothing was let through, and when there was nothing to judge", async () => {
    const { unmount } = await open({ candidates: [purchase.candidates![1]!] });
    expect(within(section("Kandidat yang diperiksa")).getByText("Tidak ada kandidat yang lolos semua batasmu.")).toBeVisible();
    unmount();
    await open({ candidates: [] });
    expect(within(section("Kandidat yang diperiksa")).getByText("Belum ada instrumen di katalog yang bisa diperiksa.")).toBeVisible();
  });

  it("shows which patterns played a part, and nothing when none did", async () => {
    const { container, unmount } = await open({ ...purchase, behavior: [{ signalId: id(21), type: "fomo", text: "Rekomendasi ini punya jeda pertimbangan 24 jam." }, { signalId: id(22), type: "recency_bias", text: "Lihat juga kinerja 1 dan 3 tahun." }] });
    const patterns = section("Pola keputusanmu");
    expect(within(patterns).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Rekomendasi ini punya jeda pertimbangan 24 jam.", "Lihat juga kinerja 1 dan 3 tahun."]);
    expect(within(patterns).getByText(/bukan penilaian tentang dirimu/)).toBeVisible();
    await expectNoAxeViolations(container);
    unmount();
    await open(purchase);
    expect(screen.queryByRole("region", { name: "Pola keputusanmu" })).toBeNull();
  });

  it("keeps what was asked and the versions it was made with", async () => {
    await open(purchase);
    const request = section("Permintaanmu");
    expect(["Nominal", "Kas bebas", "Pembelian lain", "Jangka waktu", "Kelas aset", "Dikecualikan", "Tingkat risiko"].map((term) => valueOf(request, term)))
      .toEqual(["Rp 2.000.000", "Rp 3.000.000", "Rp 50.000", "40 bulan", "Reksa dana obligasi dan Saham", "1 instrumen", "Paling tinggi 5 dari 7"]);
    const audit = section("Jejak audit");
    expect(["Model AI", "Kebijakan", "Rumus", "Bentuk hasil", "Snapshot data", "Disclaimer", "ID"].map((term) => valueOf(audit, term)))
      .toEqual(["Tidak dipakai", "policy-v1", "decision-v1, score-v1", "recommendation-v1", "snapshot-v1", "versi 1", RECOMMENDATION_ID]);
    expect(within(audit).queryByText("Prompt")).toBeNull();
    const data = section("Data yang dipakai");
    expect([valueOf(data, "Harga tertua"), valueOf(data, "Harga terbaru")]).toEqual(["20 Des 2026, 17.00 WIB", "23 Des 2026, 17.00 WIB"]);
    expect(within(data).getByText("Lihat 6 angka di baliknya")).toBeVisible();
  });

  it("names the AI that took part", async () => {
    await open({ explanation: { writtenBy: "ai", provider: { id: "contoh-ai", name: "Contoh AI" } }, versions: { ...makeRecommendation().versions, model: "gpt-contoh", prompt: "prompt-v1", answer: "output-v1", validator: "validator-v1" } });
    expect(screen.getByText("Kalimatnya ditulis AI dari Contoh AI dan sudah dicocokkan dengan datamu. Hasil, nominal, dan jumlah unitnya dihitung Iuno.")).toBeVisible();
    const audit = section("Jejak audit");
    expect([valueOf(audit, "Model AI"), valueOf(audit, "Prompt"), valueOf(audit, "Bentuk jawaban AI"), valueOf(audit, "Pemeriksa jawaban AI")]).toEqual(["gpt-contoh", "prompt-v1", "output-v1", "validator-v1"]);
  });

  it.each<[ExplanationFallback, string]>([
    ["not_configured", "AI belum diatur di server Iuno"],
    ["no_price", "harga model AI yang dipakai belum diisi di server"],
    ["not_evaluated", "model AI yang dipakai belum lolos evaluasi Iuno"],
    ["turned_off", "AI sedang kamu matikan di pengaturan"],
    ["no_consent", "kamu belum mengizinkan pemrosesan oleh AI"],
    ["budget_used_up", "sisa budget AI bulan ini tidak cukup"],
    ["provider_failed", "layanan AI sedang terganggu"],
    ["account_problem", "akun layanan AI di server perlu diperiksa"],
    ["answer_rejected", "jawaban AI tidak lolos pemeriksaan Iuno"],
    ["private_reason", "alasannya memakai pola keputusanmu, yang tidak dikirim ke AI"],
  ])("says that the words are its own because of %s", async (reason, text) => {
    await open({ explanation: { writtenBy: "iuno", reason } });
    expect(screen.getByText(`Penjelasannya memakai kalimat baku Iuno, karena ${text}. Hasil hitungannya tetap sama.`)).toBeVisible();
    expect(screen.queryByText(/ditulis AI/)).toBeNull();
  });
});

describe("a recommendation that is no longer current", () => {
  it("warns once its prices are too old and asks the same again", async () => {
    const { container } = await open({ ...purchase, freshUntil: `${shiftDate(-2)}T10:00:00.000Z` });
    const warning = section("Hasil ini mungkin sudah usang");
    expect(warning).toHaveTextContent("Harga yang dipakai sudah terlalu lama sejak");
    const address = new URL(within(warning).getByRole("link", { name: "Minta yang baru" }).getAttribute("href")!, "http://localhost");
    expect(address.pathname).toBe("/recommendations/new");
    expect([address.searchParams.get("goal"), address.searchParams.get("amount"), address.searchParams.getAll("class")]).toEqual([id(9), "2000000", ["bond_fund", "equity"]]);
    // It is still the recommendation that was given.
    expect(within(section("Rencana uangmu")).getAllByRole("listitem")).toHaveLength(2);
    await expectNoAxeViolations(container);
  });

  it("warns once its day of review is over, but not on that day", async () => {
    const { unmount } = await open({ reviewOn: shiftDate(-1) });
    expect(section("Hasil ini mungkin sudah usang")).toHaveTextContent("Tanggal tinjau ulangnya");
    unmount();
    await open({ reviewOn: shiftDate(0) });
    expect(screen.queryByText("Hasil ini mungkin sudah usang")).toBeNull();
  });
});

describe("a recommendation that cannot be shown", () => {
  it("says that it is not there", async () => {
    server.use(...recommendationHandlers().handlers);
    renderPage(<RecommendationPage id={RECOMMENDATION_ID} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Rekomendasi tidak ditemukan" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Lihat riwayat rekomendasi" })).toHaveAttribute("href", "/recommendations");
  });

  it("tries again after a failure", async () => {
    server.use(...scenarios.offline());
    renderPage(<RecommendationPage id={RECOMMENDATION_ID} />);
    await screen.findByRole("heading", { level: 1, name: "Rekomendasi belum dapat dimuat" });
    server.use(http.get(`*/v1/recommendations/${RECOMMENDATION_ID}`, () => HttpResponse.json(makeRecommendation({ reviewOn: shiftDate(9) }))));
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("heading", { level: 1, name: /Tidak perlu membeli/ })).toBeVisible();
  });
});

describe("the wording", () => {
  it("has a name for every fact, measure, and gap", () => {
    for (const type of RecommendationFactTypeSchema.options) expect(FACTS[type]?.label, type).toBeTruthy();
    for (const measure of ScoreMeasureSchema.options) expect(labelOf(measure), measure).toBeTruthy();
    for (const gap of ScoreGapSchema.options) expect(SCORE_GAPS[gap], gap).toBeTruthy();
  });

  it.each<[string, RecommendationFact["unit"], string]>([
    ["72.5432", null, "72,54 dari 100"], ["3", "level", "3 dari 7"], ["24", "months", "2 tahun"], ["1523.45678901", "idr", "Rp 1.523,45678901"],
    ["-1.5", "percentage_points", "-1,5 poin persentase"], ["7.2", "percent_per_year", "7,2% per tahun"], ["4.5", "years", "4,5 tahun"],
  ])("writes %s %s", (value, unit, text) => expect(formatFact({ value, unit }).replace(/\s/g, " ")).toBe(text));
});

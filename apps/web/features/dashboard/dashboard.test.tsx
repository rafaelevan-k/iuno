import { type FinancialBaseline, type OutcomeReview, type PortfolioHolding, type PortfolioSummary, PortfolioSummarySchema, PROBLEM_CODES, type RiskAssessment, type WatchlistItem } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hideAmounts } from "@/lib/hidden-amounts";
import { createQueryClient } from "@/lib/queries/client";
import { portfolioKeys, refreshLedger } from "@/lib/queries/portfolio";
import { sessionKeys } from "@/lib/queries/session";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { baseline, contributions, emptySummary, fixture, makeContributions, moneyMarketFund, performance, summary } from "@/test/fixtures";
import { goalHandlers, inMonths, makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { makeInstrument } from "@/test/instrument-handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { problem } from "@/test/problems";
import { makeDecision, makeRecommendation, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { makeReview, reviewHandlers } from "@/test/review-handlers";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import { makeWatched, watchlistHandlers } from "@/test/watchlist-handlers";
import Dashboard from "./dashboard";
import { Greeting } from "./greeting";
// Loaded here, so that the first test does not spend its waiting time on it. That was too long on a busy CI runner.
import "./parts";

vi.mock("@/lib/auth/leave", () => ({ leaveFor: vi.fn() }));
vi.mock("@/components/charts/time-chart", () => ({ default: ({ label, points }: { label: string; points: unknown[] }) => <div role="img" aria-label={label} data-points={points.length} /> }));

const requests = recordRequests();
const enoughSaved: FinancialBaseline = { ...baseline, emergencyFundCurrent: "4500000" };

type World = Partial<{
  summary: Partial<PortfolioSummary>;
  contributions: typeof contributions;
  baseline: FinancialBaseline;
  assessment: RiskAssessment;
  watched: WatchlistItem[];
  reviews: OutcomeReview[];
  goals: ReturnType<typeof makeGoal>[];
  recommendations: Parameters<typeof recommendationHandlers>[0];
}>;

/** Everything recorded and nothing wrong, except for what a test changes. */
function serve(world: World = {}) {
  server.use(
    ...authHandlers({ signedIn: true }).handlers,
    ...recommendationHandlers(world.recommendations ?? { recommendations: [makeRecommendation()] }).handlers,
    ...reviewHandlers(world.reviews).handlers,
    ...watchlistHandlers({ items: world.watched ?? [] }).handlers,
    ...goalHandlers(world.goals ?? [makeGoal({}, { fundedAmount: "3000000" })]).handlers,
    ...onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], baseline: world.baseline ?? enoughSaved, assessment: world.assessment ?? assess(answerAll(1)), goals: [makeGoal()], completed: true }).handlers,
    ...ledgerHandlers({ summary: fixture(PortfolioSummarySchema, { ...summary, ...world.summary }), contributions: world.contributions ?? contributions, transactions: [], instruments: [moneyMarketFund] }),
  );
}

const section = (name: string) => screen.findByRole("region", { name });
/** The parts below the value load their code after it. */
const settled = () => waitFor(() => {
  expect(screen.getByRole("region", { name: "Perlu perhatian" })).toBeInTheDocument();
  expect(screen.queryAllByRole("status")).toEqual([]);
});
async function open(world?: World) {
  serve(world);
  const page = renderPage(<Dashboard />);
  await settled();
  return page;
}
const SECTIONS = ["Nilai portofolio", "Tujuan utama", "Perlu perhatian", "Setoran rutin", "Rekomendasi terakhir", "Alokasi", "Kepemilikan"];

beforeEach(() => {
  localStorage.clear();
  hideAmounts(false);
});
afterEach(() => vi.useRealTimers());

describe("the dashboard", () => {
  it("shows what is recorded in every section", async () => {
    const { container } = await open();
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-labelledby") && within(region).getAllByRole("heading")[0]?.textContent)).toEqual(SECTIONS);

    const value = await section("Nilai portofolio");
    expect(value).toHaveTextContent(/Rp\s512\.500.*Per 20 Des 2026, 10\.00 WIB/);
    expect(value).toHaveTextContent(/Modal tercatatRp\s200\.000KasRp\s300\.000Laba\/rugi belum terealisasi\+Rp\s12\.500/);
    expect(value).toHaveTextContent("Return 3 bulan terakhir, tanpa pengaruh setoran: +2,5%");
    expect(await within(value).findByRole("img")).toHaveAttribute("data-points", "3");
    expect(await section("Perlu perhatian")).toHaveTextContent("Tidak ada yang perlu perhatianSudah diperiksa: kas, harga, dan alokasi, dana darurat, profil risiko.");
    expect(await section("Alokasi")).toHaveTextContent(/Kas58,54%Reksa dana pasar uang41,46%/);
    expect(within(await section("Alokasi")).getByRole("link", { name: "Simulasikan kalau pasar turun" })).toHaveAttribute("href", "/portfolio/scenarios");
    expect(within(await section("Kepemilikan")).getByRole("link", { name: "Test Money Market Fund" })).toHaveAttribute("href", `/portfolio#instrument-${moneyMarketFund.id}`);
    expect(await section("Tujuan utama")).toHaveTextContent(/Dana pendidikan25% terkumpulRp\s3\.000\.000 dari Rp\s12\.000\.000/);
    expect(await section("Setoran rutin")).toHaveTextContent(/Rp\s500\.000dari budget Rp\s200\.000 bulan ini/);
    expect(await section("Rekomendasi terakhir")).toHaveTextContent("Tidak memakai harga");
    expect(await section("Rekomendasi terakhir")).toHaveTextContent("Kamu belum mencatat keputusan.");
    expect(container.querySelector("mark")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("tells a new user what each part needs, without a single amount", async () => {
    server.use(
      ...authHandlers({ signedIn: true }).handlers, ...recommendationHandlers().handlers, ...reviewHandlers().handlers, ...watchlistHandlers().handlers,
      ...onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], step: "baseline" }).handlers, ...scenarios.empty(),
    );
    const { container } = renderPage(<Dashboard />);
    await settled();
    for (const name of ["Portofoliomu masih kosong", "Belum ada rekomendasi", "Belum ada tujuan aktif", "Onboarding belum selesai"]) expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    expect(await section("Perlu perhatian")).toHaveTextContent("Belum ada yang bisa diperiksa.");
    expect(await section("Setoran rutin")).toHaveTextContent("Belum ada setoran yang tercatat.");
    expect(screen.getByRole("link", { name: "Kondisi keuangan" })).toHaveAttribute("href", "/settings/finances");
    expect(screen.queryByRole("region", { name: "Alokasi" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Kepemilikan" })).toBeNull();
    // Only the deposits of this month, which are really zero.
    expect([...container.querySelectorAll("data")].map((amount) => amount.textContent)).toEqual([expect.stringMatching(/^Rp\s0$/)]);
    await expectNoAxeViolations(container);
  });

  it.each([
    ["*/v1/portfolio/summary", "Nilai portofolio belum dapat dimuat", ["Alokasi", "Kepemilikan"], "kas, harga, dan alokasi"],
    ["*/v1/portfolio/performance", "Grafik belum dapat dimuat", [], null],
    ["*/v1/portfolio/contributions", "Setoran belum dapat dimuat", [], null],
    ["*/v1/goals", "Tujuan belum dapat dimuat", [], null],
    ["*/v1/recommendations", "Rekomendasi belum dapat dimuat", [], null],
    ["*/v1/profile/financial-baselines/current", null, [], "dana darurat"],
    ["*/v1/risk-assessments/current", null, [], "profil risiko"],
    ["*/v1/watchlist", null, [], "jadwal tinjau watchlist"],
    ["*/v1/outcome-reviews/summary", null, [], "jadwal tinjauan keputusan"],
  ])("keeps the other sections when one request fails: %s", async (path, title, gone, unchecked) => {
    serve();
    let fails = true;
    server.use(http.get(path, ({ request }) => fails ? problem(request, 500, PROBLEM_CODES.internalServerError, "Something went wrong.") : undefined));
    renderPage(<Dashboard />);
    await settled();
    expect(screen.getAllByRole("alert")).toHaveLength((title === null ? 0 : 1) + (unchecked === null ? 0 : 1));
    if (title !== null) expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    for (const name of SECTIONS) expect(screen.queryByRole("region", { name }) === null, name).toBe((gone as string[]).includes(name));

    const attention = await section("Perlu perhatian");
    if (unchecked === null) expect(attention).toHaveTextContent("Tidak ada yang perlu perhatian");
    else {
      expect(attention).toHaveTextContent(`Belum dapat diperiksa: ${unchecked}.`);
      expect(attention).not.toHaveTextContent("Tidak ada yang perlu perhatian");
    }

    fails = false;
    await userEvent.click(screen.getAllByRole("button", { name: /Coba lagi|Periksa lagi/ })[0]!);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await settled();
    expect(await section("Perlu perhatian")).toHaveTextContent("Tidak ada yang perlu perhatian");
  });

  it.each(["offline", "unavailable", "rateLimited"] as const)("shows no amount at all without the API: %s", async (name) => {
    server.use(...scenarios[name]());
    const { container } = renderPage(<Dashboard />);
    expect(await screen.findByRole("heading", { name: "Nilai portofolio belum dapat dimuat" })).toBeInTheDocument();
    await settled();
    expect(container.querySelectorAll("data")).toHaveLength(0);
    expect(container).not.toHaveTextContent("Tidak ada yang perlu perhatian");
  });

  it("claims nothing while it is loading", () => {
    serve();
    server.use(http.get("*/v1/*", () => new Promise<HttpResponse<null>>(() => {})));
    const { container } = renderPage(<Dashboard />);
    expect(screen.getByRole("status", { name: "Memuat nilai portofolio" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Memeriksa yang perlu perhatian" })).toBeInTheDocument();
    expect(container.querySelectorAll("data")).toHaveLength(0);
    expect(container).not.toHaveTextContent(/Tidak ada yang perlu perhatian|Belum ada/);
  });

  it("keeps the last known figures without a connection, with the age that they have", async () => {
    const { queryClient } = await open();
    const { dataUpdatedAt } = queryClient.getQueryState(portfolioKeys.summary())!;
    server.use(...scenarios.offline());
    await act(() => queryClient.invalidateQueries({ queryKey: portfolioKeys.summary() }));
    expect(queryClient.getQueryState(portfolioKeys.summary())).toMatchObject({ dataUpdatedAt, error: null });
    expect(await section("Nilai portofolio")).toHaveTextContent(/Rp\s512\.500/);
    expect(screen.queryByText(/belum dapat diperbarui|Belum dapat diperiksa/)).toBeNull();
  });

  it("keeps the last known figures when an update goes wrong, and says so", async () => {
    const { queryClient } = await open();
    server.use(...scenarios.broken());
    void queryClient.invalidateQueries({ queryKey: portfolioKeys.summary() });
    expect(await screen.findByRole("heading", { name: "Nilai portofolio belum dapat diperbarui" })).toBeInTheDocument();
    expect(await section("Nilai portofolio")).toHaveTextContent(/Rp\s512\.500/);
    expect(await section("Perlu perhatian")).toHaveTextContent("Belum dapat diperiksa: kas, harga, dan alokasi.");
    expect(await section("Kepemilikan")).toHaveTextContent("Test Money Market Fund");
  });
});

describe("the greeting", () => {
  const at = (instant: string) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(instant) });
    server.use(...authHandlers({ signedIn: true }).handlers);
    renderPage(<Greeting />);
  };

  // The time zone of the device does not matter: these are instants.
  it.each([
    ["2026-12-23T20:59:00Z", "Selamat malam", "Kamis, 24 Desember 2026"],
    ["2026-12-23T21:00:00Z", "Selamat pagi", "Kamis, 24 Desember 2026"],
    ["2026-12-24T03:59:00Z", "Selamat pagi", "Kamis, 24 Desember 2026"],
    ["2026-12-24T04:00:00Z", "Selamat siang", "Kamis, 24 Desember 2026"],
    ["2026-12-24T08:00:00Z", "Selamat sore", "Kamis, 24 Desember 2026"],
    ["2026-12-24T11:00:00Z", "Selamat malam", "Kamis, 24 Desember 2026"],
    ["2026-12-24T17:00:00Z", "Selamat malam", "Jumat, 25 Desember 2026"],
  ])("follows the clock in Jakarta: %s", async (instant, greeting, day) => {
    at(instant);
    expect(await screen.findByRole("heading", { name: `${greeting}, Pemilik` })).toBeInTheDocument();
    expect(screen.getByText(day)).toHaveAttribute("datetime", new Date(Date.parse(instant) + 7 * 3_600_000).toISOString().slice(0, 10));
  });

  it("does not put the time of the build in the page", () => {
    const html = renderToString(<QueryClientProvider client={createQueryClient()}><Greeting /></QueryClientProvider>);
    expect(html).toContain("Selamat datang");
    expect(html).not.toMatch(/<time|20\d\d/);
  });

  // The layout loads the account too, so it can be there before the page is.
  it("takes over the HTML from the server, also when the name is known already", async () => {
    const container = document.createElement("div");
    const page = (client = createQueryClient()) => <QueryClientProvider client={client}><Greeting /></QueryClientProvider>;
    container.innerHTML = renderToString(page());
    const client = createQueryClient();
    client.setQueryData(sessionKeys.account, { id: crypto.randomUUID(), name: "Pemilik Lama", email: "owner@example.com" });
    const onRecoverableError = vi.fn();
    const root = await act(async () => hydrateRoot(container, page(client), { onRecoverableError }));
    expect(container).toHaveTextContent(/Selamat (pagi|siang|sore|malam), Pemilik/);
    expect(onRecoverableError).not.toHaveBeenCalled();
    act(() => root.unmount());
  });
});

describe("hiding amounts", () => {
  const user = userEvent.setup();
  const world: World = {
    summary: { cashIncomplete: { missingAmount: "77000", since: "2026-08-02" } },
    baseline,
    recommendations: { recommendations: [makeRecommendation({ summary: "Simpan Rp200.000 sebagai kas." })] },
  };

  it("covers every one of them, and remembers it on this device", async () => {
    const { container, unmount } = await open(world);
    expect(container).toHaveTextContent(/77\.000/);
    await user.click(screen.getByRole("button", { name: "Sembunyikan nominal" }));
    const expectHidden = (page: HTMLElement) => {
      expect(page.textContent).not.toMatch(/\d{1,3}\.\d{3}/);
      expect(page).toHaveTextContent("Catat setoran minimal Rp •••••nominal disembunyikan dengan tanggal itu");
      expect(page).toHaveTextContent("Grafik ikut disembunyikan bersama nominalnya.");
      expect(within(page).queryByRole("img")).toBeNull();
      // Shares are no amounts.
      expect(page).toHaveTextContent("58,54%");
    };
    expectHidden(container);
    await expectNoAxeViolations(container);
    unmount();

    const again = renderPage(<Dashboard />);
    await settled();
    expectHidden(again.container);
    await user.click(screen.getByRole("button", { name: "Tampilkan nominal" }));
    expect(again.container).toHaveTextContent(/Rp\s512\.500/);
    expect(localStorage).toHaveLength(0);
  });

  it("also works where the browser keeps nothing", async () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const) vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new DOMException("Denied", "SecurityError"); });
    const { container } = await open(world);
    await user.click(screen.getByRole("button", { name: "Sembunyikan nominal" }));
    expect(container.textContent).not.toMatch(/\d{1,3}\.\d{3}/);
    await user.click(screen.getByRole("button", { name: "Tampilkan nominal" }));
    expect(container).toHaveTextContent(/Rp\s512\.500/);
    vi.restoreAllMocks();
  });

  it("follows another tab", async () => {
    const { container } = await open(world);
    localStorage.setItem("iuno:hide-amounts", "1");
    window.dispatchEvent(new StorageEvent("storage", { key: "iuno:hide-amounts" }));
    await waitFor(() => expect(container.textContent).not.toMatch(/\d{1,3}\.\d{3}/));
  });
});

describe("what needs attention", () => {
  const held = summary.holdings[0]!;
  const holding = (name: string, overrides: Partial<PortfolioHolding> = {}): PortfolioHolding => ({ ...held, ...overrides, instrument: { ...held.instrument, id: crypto.randomUUID(), name } });
  const drift = (maxDriftPercent: string, isOverLimit: boolean, driftPercent = maxDriftPercent): PortfolioSummary["allocationDrift"] =>
    ({ goalCount: 1, maxDriftPercent, limitPercent: "5", isOverLimit, items: [{ assetClass: "bond_fund", percent: "10", targetPercent: "22.5", driftPercent, driftAmount: "0" }] });
  const titles = async () => within(await section("Perlu perhatian")).queryAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);

  it("lists everything at once, the most basic first, each with a way to solve it", async () => {
    const bond = holding("Obligasi Lama", { maturedOn: "2026-12-15", priceQuality: "stale" });
    const [stale, never] = [holding("Dana Basi", { priceQuality: "stale" }), holding("Dana Baru", { priceQuality: "unavailable" })];
    const { container } = await open({
      summary: { cashIncomplete: { missingAmount: "77000", since: "2026-08-02" }, holdings: [held, bond, stale, never], allocationDrift: drift("12.5", true, "-12.5") },
      baseline,
      assessment: assess(answerAll(1), { reassessmentReasons: ["OLDER_THAN_12_MONTHS", "BASELINE_CHANGED"] }),
      watched: [makeWatched(makeInstrument({ name: "Bank Contoh" }), { reviewOn: shiftDate(0), alerts: [{ type: "review_due", since: "2026-12-22T03:00:00.000Z" }] }), makeWatched(makeInstrument({ name: "Belum Waktunya" }), { alerts: [{ type: "stale_price", since: "2026-12-22T03:00:00.000Z" }] })],
      reviews: [makeReview(), makeReview({ dueOn: shiftDate(-3) }), makeReview({ dueOn: shiftDate(3) })],
    });
    expect(await titles()).toEqual([
      "Setoran kas belum lengkap", "Obligasi sudah jatuh tempo", "Alokasi melewati batas selisih", "Harga 2 instrumen belum bisa diandalkan", "Dana darurat belum mencapai target", "Profil risiko perlu dinilai ulang",
      "Instrumen di watchlist perlu ditinjau", "2 keputusan perlu ditinjau",
    ]);
    const attention = await section("Perlu perhatian");
    expect(within(attention).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/portfolio?add=contribution", `/portfolio#instrument-${bond.instrument.id}`, "/portfolio", "/portfolio", "/settings/finances", "/settings/risk-profile", "/explore?tab=watchlist", "/behavior?tab=reviews",
    ]);
    expect(attention).toHaveTextContent(/Mulai 2 Agu 2026.*Catat setoran minimal Rp\s77\.000/);
    expect(attention).toHaveTextContent("Dana Basi, Dana Baru. Harganya");
    expect(attention).toHaveTextContent("Reksa dana obligasi 12,5 poin persentase di bawah target. Batas wajarnya 5 poin persentase.");
    expect(attention).toHaveTextContent(/Tercatat Rp\s1\.000\.000,50 dari Rp\s4\.500\.000/);
    expect(attention).toHaveTextContent("lebih dari 12 bulan. Kondisi keuanganmu berubah banyak");
    expect(attention).toHaveTextContent("Bank Contoh.");
    expect(attention).not.toHaveTextContent(/Belum Waktunya|Tidak ada yang perlu perhatian/);
    await expectNoAxeViolations(container);
  });

  it("leads to the one instrument without a usable price, and names only a few of many", async () => {
    const one = holding("Dana Basi", { priceQuality: "warning" });
    const { unmount } = await open({ summary: { holdings: [held, one] } });
    expect(await titles()).toEqual(["Harga satu instrumen belum bisa diandalkan"]);
    expect(within(await section("Perlu perhatian")).getByRole("link")).toHaveAttribute("href", `/explore/${one.instrument.id}`);
    unmount();
    await open({ summary: { holdings: ["A", "B", "C", "D", "E"].map((name) => holding(name, { priceQuality: "stale" })) } });
    expect(await section("Perlu perhatian")).toHaveTextContent("A, B, C, dan 2 lainnya.");
  });

  it("leaves a difference within the limit alone", async () => {
    await open({ summary: { allocationDrift: drift("5", false) } });
    expect(await titles()).toEqual([]);
    expect(await section("Alokasi")).toHaveTextContent("Semua selisih masih dalam batas 5 poin persentase.");
  });

  it("names the difference next to the allocation once it is over the limit", async () => {
    await open({ summary: { allocationDrift: drift("12.5", true) } });
    expect(await section("Alokasi")).toHaveTextContent("Reksa dana obligasi 12,5 poin persentase di atas target, melebihi batas 5 poin persentase.");
    expect(await section("Alokasi")).toHaveTextContent("10% target 22,5%");
  });

  it("does not judge the allocation without a target", async () => {
    await open();
    expect(await section("Alokasi")).toHaveTextContent("Belum ada target pembanding.");
    expect(await section("Alokasi")).not.toHaveTextContent("batas");
  });

  it("is satisfied with an emergency fund of exactly the target, to the cent", async () => {
    const { unmount } = await open({ baseline: { ...baseline, emergencyFundCurrent: "4500000.00" } });
    expect(await titles()).toEqual([]);
    unmount();
    await open({ baseline: { ...baseline, emergencyFundCurrent: "4499999.99" } });
    expect(await titles()).toEqual(["Dana darurat belum mencapai target"]);
  });

  it("does not mention a review before its day", async () => {
    await open({ reviews: [makeReview({ dueOn: shiftDate(1) })] });
    expect(await titles()).toEqual([]);
  });
});

describe("the value", () => {
  it("draws the period that was chosen, and links to the details of it", async () => {
    await open();
    const value = await section("Nilai portofolio");
    expect(within(value).getByRole("button", { name: "3 bulan" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(value).getByRole("button", { name: "Semua" }));
    await waitFor(() => expect(requests.loaded).toContain("/api/v1/portfolio/performance?period=all"));
    expect(await within(value).findByText(/Return sejak awal/)).toBeInTheDocument();
    expect(within(value).getByRole("link", { name: "Rincian kinerja" })).toHaveAttribute("href", "/portfolio?tab=performance&period=all");
  });

  it("waits for a second day, and explains a chart that is higher than the value", async () => {
    serve();
    server.use(http.get("*/v1/portfolio/performance", () => HttpResponse.json({ ...performance, points: performance.points.slice(0, 1), returnPercent: null, assumedDeposits: "77000" })));
    renderPage(<Dashboard />);
    const value = await section("Nilai portofolio");
    expect(await within(value).findByText(/Baru ada satu hari/)).toBeInTheDocument();
    expect(within(value).getByText(/Grafik ini lebih tinggi/)).toBeInTheDocument();
    expect(value).not.toHaveTextContent("Return");
    expect(within(value).queryByRole("img")).toBeNull();
  });
});

describe("the holdings", () => {
  it("are the five largest, by amount and not by text", async () => {
    const held = summary.holdings[0]!;
    const values = ["9", "10", "1000", "200", "30", "4000"];
    await open({ summary: { holdings: values.map((currentValue) => ({ ...held, currentValue, instrument: { ...held.instrument, id: crypto.randomUUID(), name: `Dana ${currentValue}` } })) } });
    const holdings = await section("Kepemilikan");
    expect(within(holdings).getAllByRole("listitem").map((item) => within(item).getByRole("link").textContent)).toEqual(["Dana 4000", "Dana 1000", "Dana 200", "Dana 30", "Dana 10"]);
    expect(within(holdings).getByRole("link", { name: "Lihat semua (6)" })).toHaveAttribute("href", "/portfolio");
  });

  it("can be missing while there is cash", async () => {
    await open({ summary: { ...emptySummary, transactionCount: 1, cashBalance: "500000", totalValue: "500000", allocation: [{ assetClass: "cash", value: "500000", percent: "100" }] } });
    expect(within(await section("Kepemilikan")).getByRole("heading", { name: "Belum ada kepemilikan" })).toBeInTheDocument();
    expect(await section("Alokasi")).toHaveTextContent("Kas100%");
  });
});

describe("the main goal", () => {
  it("is the most important active one", async () => {
    await open({ goals: [makeGoal({ name: "Ketiga", priority: 3 }, { id: crypto.randomUUID() }), makeGoal({ name: "Dijeda", priority: 1 }, { id: crypto.randomUUID(), status: "paused" }), makeGoal({ name: "Kedua", priority: 2 }, { id: crypto.randomUUID() })] });
    const goal = await section("Tujuan utama");
    expect(within(goal).getByRole("heading", { level: 3 })).toHaveTextContent("Kedua");
    expect(goal).toHaveTextContent("ada 1 tujuan aktif lain");
    expect(goal).toHaveTextContent(/Butuh Rp\s[\d.]+ per bulan sampai/);
  });

  it("says when it is reached or too late", async () => {
    const { unmount } = await open({ goals: [makeGoal({}, { fundedAmount: "15000000" })] });
    expect(await section("Tujuan utama")).toHaveTextContent(/125% terkumpul.*Tercapai/);
    expect(await section("Tujuan utama")).not.toHaveTextContent("Butuh");
    unmount();
    await open({ goals: [makeGoal({ targetDate: inMonths(-1) })] });
    expect(await section("Tujuan utama")).toHaveTextContent("Tenggat terlewat");
  });
});

describe("the deposits", () => {
  it.each([
    [["100000", "0"], { streak: 1, firstMonth: "2026-11" }, "Bulan lalu ada setoran, bulan ini belum."],
    [["100000", "50000"], { streak: 2, firstMonth: "2026-11" }, "2 bulan berturut-turut ada setoran."],
    [["1", "1", "1", "0"], { streak: 3, firstMonth: "2026-09" }, "3 bulan berturut-turut ada setoran sampai bulan lalu."],
    [["1", "0", "0"], { streak: 0, firstMonth: "2026-10" }, "Belum ada setoran bulan ini maupun bulan lalu."],
    [["1"], { streak: 1, firstMonth: "2026-12" }, "Bulan ini ada setoran."],
  ])("say how regular they are: %j", async (deposits, overrides, text) => {
    await open({ contributions: makeContributions(deposits, overrides) });
    expect(await section("Setoran rutin")).toHaveTextContent(text);
  });

  it("name every month, also for who cannot see the moons", async () => {
    await open({ contributions: makeContributions(["100000", "0", "250000.5"], { firstMonth: "2026-10" }) });
    const months = within(await section("Setoran rutin")).getAllByRole("listitem").map((item) => item.querySelector(".sr-only")?.textContent?.replace(/\s/g, " "));
    expect(months).toHaveLength(12);
    expect(months.slice(-4)).toEqual(["September 2026: sebelum setoran pertama", "Oktober 2026: Rp 100.000", "November 2026: tidak ada setoran", "Desember 2026: Rp 250.000,50"]);
  });

  it("are compared with the budget only when there is one", async () => {
    const { unmount } = await open({ contributions: makeContributions(["150000"]) });
    const deposits = await section("Setoran rutin");
    expect(deposits).toHaveTextContent(/Rp\s150\.000dari budget Rp\s200\.000/);
    expect(deposits).not.toHaveTextContent("Lebih dari budget");
    unmount();
    const more = await open({ contributions: makeContributions(["200002"]) });
    expect(await section("Setoran rutin")).toHaveTextContent("Lebih dari budget bulananmu.");
    more.unmount();
    await open({ baseline: { ...enoughSaved, investableBudget: "0" } });
    expect(await section("Setoran rutin")).not.toHaveTextContent("dari budget");
  });

  it("are loaded again after a change in the ledger", async () => {
    const { queryClient } = await open();
    const timesLoaded = () => requests.loaded.filter((path) => path === "/api/v1/portfolio/contributions").length;
    expect(timesLoaded()).toBe(1);
    await act(() => refreshLedger(queryClient));
    await waitFor(() => expect(timesLoaded()).toBe(2));
  });
});

describe("the latest recommendation", () => {
  it.each([
    [makeDecision({ decision: "accept", decidedAt: "2026-12-24T04:00:00.000Z" }), "Diterima24 Des 2026"],
    [makeDecision({ decision: "defer", reviewOn: "2026-12-01" }), "DitundaWaktunya ditinjau lagi sejak 1 Des 2026"],
    [makeDecision({ decision: "defer", reviewOn: "2999-01-01" }), "DitundaTinjau lagi 1 Jan 2999"],
  ])("shows what was decided last", async (decision, text) => {
    const item = makeRecommendation();
    await open({ recommendations: { recommendations: [item], decisions: [decision, makeDecision({ decision: "reject", reason: "Dulu." })] } });
    const latest = await section("Rekomendasi terakhir");
    await waitFor(() => expect(latest).toHaveTextContent(text));
    expect(latest).not.toHaveTextContent("Ditolak");
    expect(within(latest).getByRole("link", { name: "Buka rekomendasi" })).toHaveAttribute("href", `/recommendations/${item.id}`);
    expect(requests.loaded).toContain("/api/v1/recommendations?limit=1");
  });
});

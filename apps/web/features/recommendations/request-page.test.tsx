import { PROBLEM_CODES, type FinancialBaseline, type Goal, type Instrument, type Settings } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse, type HttpHandler } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { baseline as savedBaseline } from "@/test/fixtures";
import { inMonths, makeGoal } from "@/test/goal-handlers";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { problem } from "@/test/problems";
import { makeSettings, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { choose } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { answerAll, assess } from "@/test/risk-profile-handlers";
import { server } from "@/test/server";
import RequestPage from "./request-page";

const [HOUSE, LAPTOP, OLD] = ["00000000-0000-4000-8000-000000000101", "00000000-0000-4000-8000-000000000102", "00000000-0000-4000-8000-000000000103"] as const;
const [MONEY, SHARES, GONE] = ["00000000-0000-4000-8000-000000000201", "00000000-0000-4000-8000-000000000202", "00000000-0000-4000-8000-000000000203"] as const;
const REQUESTS = "/api/v1/recommendation-requests";

const house = makeGoal({ name: "DP rumah", targetDate: inMonths(40), priority: 1 }, { id: HOUSE });
const laptop = makeGoal({ name: "Laptop", targetDate: inMonths(8), priority: 2 }, { id: LAPTOP });
const moneyFund = makeInstrument({ id: MONEY, name: "Dana Kas Aman" });
const shares = makeInstrument({ id: SHARES, name: "Bank Contoh", symbol: "BCON", assetClass: "equity" });

/** An emergency fund that is full, so the money itself decides. */
const settled: FinancialBaseline = { ...savedBaseline, emergencyFundCurrent: "4500000", emergencyFundTarget: "4500000", investableBudget: "200000", liquidityNeed: "0" };

const record = recordRequests();
const sent = () => record.sent.filter(({ path }) => path === REQUESTS);

/** Nothing has a size in jsdom, so the currency and its number are told apart by any space. */
const text = (value: string) => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s"));

type Options = Parameters<typeof onboardingHandlers>[0] & { settings?: Partial<Settings>; goals?: Goal[]; catalog?: Instrument[]; address?: string; /** These answer before the others. */ first?: HttpHandler[] };

const COMPLETE: Options = { consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, assessment: assess(answerAll(1), { maxInstrumentRiskLevel: 4 }), completed: true, goals: [house], baseline: settled };
const down = (path: string) => http.get(path, ({ request }) => problem(request, 503, PROBLEM_CODES.serviceUnavailable, "Down."));

/** With a complete profile, unless `options` replace it. */
const open = (options: Options = {}) => openWith({ ...COMPLETE, ...options });

const CATALOG = [moneyFund, shares, makeInstrument({ id: GONE, name: "Obligasi Lama", status: "matured" })];

async function openWith({ settings, address = "", catalog = CATALOG, first = [], ...profile }: Options) {
  window.history.replaceState(null, "", `/recommendations/new${address}`);
  const onboarding = onboardingHandlers(profile);
  const recommendations = recommendationHandlers({ settings: makeSettings(settings) });
  server.use(...first, ...onboarding.handlers, ...instrumentHandlers(catalog).handlers, ...recommendations.handlers);
  const view = renderPage(<RequestPage />);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user: userEvent.setup(), onboarding: onboarding.state, requests: recommendations.state, ...view };
}

const amount = () => screen.getByLabelText<HTMLInputElement>("Nominal");
const freeCash = () => screen.getByLabelText<HTMLInputElement>("Kas bebas");
const horizon = () => screen.getByLabelText<HTMLInputElement>("Jangka waktu dalam bulan");
const send = () => screen.getByRole("button", { name: "Minta rekomendasi" });
const cash = () => within(screen.getByRole("region", { name: "Dana yang bisa diinvestasikan" }));
const row = (term: string) => cash().getByText(term).closest("dt")!.parentElement!;

beforeEach(() => { window.history.replaceState(null, "", "/"); });

describe("what the form starts with", () => {
  it("uses the only goal, its date, and the monthly budget, but never assumes the free cash", async () => {
    const { container } = await open();
    expect(screen.getByRole("combobox", { name: "Tujuan" })).toHaveTextContent("DP rumah");
    expect(horizon()).toHaveValue("40");
    expect(amount()).toHaveValue("200.000");
    expect(freeCash()).toHaveValue("");
    await expectNoAxeViolations(container);
  });

  it.each<[string, Instrument[], RegExp]>([
    ["there is nothing in the catalog", [], /Katalogmu masih kosong/],
    ["nothing in the catalog has all its facts and a price", [{ ...moneyFund, price: null }, { ...shares, metadata: { status: "partial", missing: ["riskLevel"], source: "Prospektus", verifiedOn: "2026-12-01" } }], /Belum ada instrumen yang datanya lengkap/],
  ])("says so before anything is filled in when %s", async (_case, catalog, notice) => {
    const { container } = await open({ catalog });
    expect(screen.getByText(notice)).toBeVisible();
    expect(screen.getByRole("link", { name: "Buka katalog" })).toHaveAttribute("href", "/explore");
    await expectNoAxeViolations(container);
  });

  it("does not mention the catalog when something in it can be judged", async () => {
    await open({ catalog: [shares, { ...moneyFund, metadata: { status: "complete", missing: [], source: "Prospektus", verifiedOn: "2026-12-01" }, price: { unitPrice: "1500", asOf: "2026-12-01T09:00:00.000Z", source: "manual", quality: "valid" } }] });
    expect(screen.queryByRole("link", { name: "Buka katalog" })).toBeNull();
  });

  it("takes all goals together when there are several, and the horizon from the questionnaire", async () => {
    await open({ goals: [house, laptop], assessment: assess({ ...answerAll(1), time_until_use: "3_to_5_years" }) });
    expect(screen.getByRole("combobox", { name: "Tujuan" })).toHaveTextContent("Semua tujuan aktif");
    expect(horizon()).toHaveValue("36");
  });

  it("fills in what a link says", async () => {
    await open({ goals: [house, laptop], address: `?goal=${LAPTOP}&amount=150000&class=bond_fund&class=equity` });
    expect(screen.getByRole("combobox", { name: "Tujuan" })).toHaveTextContent("Laptop");
    expect(horizon()).toHaveValue("8");
    expect(amount()).toHaveValue("150.000");
    expect(screen.getAllByRole("checkbox", { checked: true }).map((box) => box.closest("label")!.textContent)).toEqual(["Reksa dana obligasi", "Saham"]);
  });

  it("judges only the instruments of a link, whatever their class", async () => {
    const { user, requests } = await open({ address: `?instrument=${MONEY}&instrument=${SHARES}` });
    expect(screen.getByText("Dana Kas Aman")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Lepas Bank Contoh" }));
    await user.type(freeCash(), "500000");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toMatchObject([{ assetClasses: null, constraints: { instrumentIds: [MONEY] } }]));
  });

  it("says what it could not use from a link", async () => {
    await open({ goals: [house, { ...laptop, status: "paused" }], address: `?goal=${LAPTOP}&instrument=${GONE}&amount=banyak&class=cash` });
    expect(screen.getByText(/Tujuan “Laptop” sedang tidak aktif/)).toBeVisible();
    expect(screen.getByText(/1 instrumen dari tautan ini tidak bisa dipilih/)).toBeVisible();
    expect(amount()).toHaveValue("200.000");
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(6);
  });

  it("only offers goals that the API accepts", async () => {
    const { user } = await open({ goals: [house, makeGoal({ name: "Liburan lalu" }, { id: OLD, targetDate: "2026-01-01" }), { ...laptop, status: "paused" }] });
    await user.click(screen.getByRole("combobox", { name: "Tujuan" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Semua tujuan aktif", "DP rumah"]);
  });
});

describe("the horizon", () => {
  it("follows the goal until the user chooses one", async () => {
    const { user, requests } = await open({ goals: [house, laptop], address: `?goal=${HOUSE}` });
    await choose(user, "Tujuan", "Laptop");
    expect(horizon()).toHaveValue("8");
    await user.clear(horizon());
    await user.type(horizon(), "6");
    await choose(user, "Tujuan", "DP rumah");
    expect(horizon()).toHaveValue("6");
    await user.type(freeCash(), "500000");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toMatchObject([{ goalId: HOUSE, horizonMonths: 6 }]));
  });

  it("is left to the API while it is the goal's own", async () => {
    const { user, requests } = await open();
    await user.type(freeCash(), "500000");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toHaveLength(1));
    expect(requests.requests[0]).not.toHaveProperty("horizonMonths");
  });

  it.each([["41", /1 sampai 40 bulan, paling lama sampai tanggal tujuanmu/], ["0", /1 sampai 40 bulan/], ["dua", /1 sampai 40 bulan/]])("refuses %s months", async (months, message) => {
    const { user } = await open();
    await user.type(freeCash(), "500000");
    await user.clear(horizon());
    await user.type(horizon(), months);
    await user.click(send());
    expect(await screen.findByText(message)).toBeVisible();
    expect(horizon()).toHaveFocus();
    expect(sent()).toEqual([]);
  });

  it("can be longer without a goal", async () => {
    const { user, requests } = await open({ goals: [house, laptop] });
    await user.type(freeCash(), "500000");
    await user.clear(horizon());
    await user.type(horizon(), "120");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toMatchObject([{ goalId: null, horizonMonths: 120 }]));
  });
});

describe("the money that can be invested", () => {
  it("is worked out while typing, from every part", async () => {
    const { user } = await open({ baseline: { ...settled, liquidityNeed: "100000" }, settings: { cashBuffer: "20000" } });
    expect(row("Bisa diinvestasikan")).toHaveTextContent("Tidak tersedia");
    await user.type(freeCash(), "250000");
    expect(row("Kas bebas")).toHaveTextContent(text("Rp 150.000"));
    expect(row("Kas bebas")).toHaveTextContent(text("Sudah dikurangi kebutuhan likuiditas Rp 100.000"));
    expect(row("Yang lebih kecil dari keduanya")).toHaveTextContent(text("Rp 150.000"));
    expect(row("Bisa diinvestasikan")).toHaveTextContent(text("Rp 130.000"));
    await user.type(screen.getByLabelText(/Pembelian lain/), "30000,5");
    expect(row("Pembelian lain")).toHaveTextContent(text("Rp 30.000,5"));
    expect(row("Bisa diinvestasikan")).toHaveTextContent(text("Rp 99.999,5"));
  });

  it("tells how much is short when nothing is left", async () => {
    const { user } = await open({ settings: { cashBuffer: "300000" } });
    await user.type(freeCash(), "500000");
    expect(cash().getByText(text("Masih kurang Rp 100.000"))).toBeVisible();
    expect(row("Bisa diinvestasikan")).toHaveTextContent(text("Rp 0"));
  });

  it.each([
    ["1000000", /di bawah batas paling sedikit Rp\s1\.500\.000 atau 1 bulan pengeluaran/],
    ["2000000", /masih kurang Rp\s2\.500\.000 dari target\. Sampai penuh, hanya reksa dana pasar uang/],
  ])("warns with %s in the emergency fund", async (emergencyFundCurrent, message) => {
    const { user } = await open({ baseline: { ...settled, emergencyFundCurrent } });
    expect(cash().queryByText(/Dana daruratmu/)).toBeNull();
    await user.type(freeCash(), "500000");
    expect(cash().getByText(message)).toBeVisible();
  });

  it("warns above the monthly budget, but lets it through", async () => {
    const { user, requests } = await open();
    await user.clear(amount());
    await user.type(amount(), "300000");
    expect(cash().getByText(text("di atas budget investasi bulananmu, Rp 200.000"))).toBeVisible();
    await user.type(freeCash(), "300000");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toMatchObject([{ amount: "300000", confirmedFreeCash: "300000" }]));
  });

  it("does not make up the cash buffer when it cannot be loaded", async () => {
    const { user, requests } = await open({ first: [down("*/v1/settings")] });
    expect(await cash().findByText(/Cadangan kasmu belum dapat dimuat/)).toBeVisible();
    await user.type(freeCash(), "500000");
    expect(row("Cadangan kas")).toHaveTextContent("Tidak tersedia");
    expect(row("Bisa diinvestasikan")).toHaveTextContent("Tidak tersedia");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toHaveLength(1));
  });
});

describe("sending", () => {
  it("refuses more than the free cash, at the amount", async () => {
    const { user, container } = await open();
    await user.type(freeCash(), "199999,99");
    await user.click(send());
    expect(await screen.findByText(/Nominal ini melebihi kas bebasmu/)).toBeVisible();
    expect(amount()).toHaveFocus();
    expect(amount()).toHaveAccessibleDescription(/melebihi kas bebasmu/);
    expect(sent()).toEqual([]);
    await expectNoAxeViolations(container);
    await user.clear(freeCash());
    await user.type(freeCash(), "200000");
    await user.click(send());
    await waitFor(() => expect(sent()).toHaveLength(1));
  });

  it("asks for what is empty", async () => {
    const { user } = await open({ baseline: { ...settled, investableBudget: "0" } });
    expect(amount()).toHaveValue("");
    await user.click(send());
    expect(await screen.findByText("Isi nominal yang ingin diinvestasikan.")).toBeVisible();
    expect(screen.getByText("Isi kas bebasmu, atau 0 kalau tidak ada.")).toBeVisible();
    await user.type(amount(), "0");
    expect(await screen.findByText("Nominalnya harus lebih dari nol.")).toBeVisible();
    for (const box of screen.getAllByRole("checkbox")) await user.click(box);
    await user.click(send());
    expect(await screen.findByText("Pilih paling sedikit satu kelas aset.")).toBeVisible();
    expect(sent()).toEqual([]);
  });

  it("sends every choice", async () => {
    const { user, requests } = await open();
    await user.type(freeCash(), "1000000");
    await user.type(screen.getByLabelText(/Pembelian lain/), "25000");
    await user.click(screen.getByRole("checkbox", { name: "Saham" }));
    await choose(user, "Tingkat risiko paling tinggi", "2 dari 7");
    await user.click(screen.getByRole("button", { name: "Tambah instrumen: Jangan nilai instrumen ini" }));
    const search = screen.getByRole("combobox", { name: "Instrumen" });
    await waitFor(() => expect(search).toHaveFocus());
    expect(screen.queryByText(/instrumen baru/)).toBeNull();
    await user.type(search, "kas aman{Enter}");
    await waitFor(() => expect(screen.getByRole("button", { name: "Tambah instrumen: Jangan nilai instrumen ini" })).toHaveFocus());
    await user.click(send());
    await waitFor(() => expect(requests.requests).toEqual([{
      goalId: HOUSE, amount: "200000", confirmedFreeCash: "1000000",
      assetClasses: ["money_market_fund", "bond_fund", "equity_fund", "government_bond", "corporate_bond"],
      constraints: { instrumentIds: null, excludedInstrumentIds: [MONEY], maxRiskLevel: 2, committedPurchases: "25000" },
    }]));
  });

  it("makes one request of a double click, and opens it", async () => {
    const { user, requests } = await open();
    await user.type(freeCash(), "500000");
    const button = send();
    act(() => { button.click(); button.click(); });
    await user.dblClick(button);
    await waitFor(() => expect(window.location.pathname).toBe(`/recommendations/requests/${requests.jobs[0]!.id}`));
    expect(requests.requests).toHaveLength(1);
    expect(new Set(sent().map(({ key }) => key)).size).toBe(1);
  });

  it("makes one request when the answer got lost and it is sent again", async () => {
    const { user, requests } = await open();
    await user.type(freeCash(), "500000");
    server.use(http.post("*/v1/recommendation-requests", () => HttpResponse.error(), { once: true }));
    await user.click(send());
    expect(await screen.findByText(/Iuno belum bisa dihubungi/)).toBeVisible();
    expect(freeCash()).toHaveValue("500.000");
    await user.click(send());
    await waitFor(() => expect(requests.requests).toHaveLength(1));
    const keys = sent().map(({ key }) => key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it("shows at its field what the API refused", async () => {
    const { user } = await open();
    await user.type(freeCash(), "500000");
    server.use(http.post("*/v1/recommendation-requests", ({ request }) => problem(request, 400, PROBLEM_CODES.validationError, "Invalid.", { errors: [{ path: ["body", "goalId"], code: "custom", message: "Tujuan ini sedang tidak aktif. Aktifkan dulu atau pilih tujuan lain." }] })));
    await user.click(send());
    expect(await screen.findByText(/Tujuan ini sedang tidak aktif/)).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Tujuan" })).toHaveFocus();
  });
});

describe("an incomplete profile", () => {
  const links = () => screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]);

  it("names every part that is missing, each with its own link", async () => {
    const { container } = await openWith({ consents: ["privacy_notice"], address: `?goal=${HOUSE}&amount=150000` });
    expect(screen.getByRole("heading", { name: /Lengkapi dulu \d hal ini/ })).toBeVisible();
    const back = encodeURIComponent(`/recommendations/new?goal=${HOUSE}&amount=150000`);
    expect(links()).toEqual([
      ["Baca dan setujui", "/onboarding"],
      ["Isi kondisi keuangan", `/settings/finances?next=${back}`],
      ["Nilai profil risiko", `/settings/risk-profile?next=${back}`],
      ["Buka Tujuan", "/goals"],
    ]);
    expect(screen.queryByRole("button", { name: "Minta rekomendasi" })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("asks for a new assessment when the last one no longer applies", async () => {
    await open({ assessment: assess(answerAll(1), { reassessmentReasons: ["OLDER_THAN_12_MONTHS", "BASELINE_CHANGED"] }) });
    expect(screen.getByText(/perlu dinilai ulang\. Penilaian ini sudah lebih dari 12 bulan\. Kondisi keuanganmu berubah besar/)).toBeVisible();
    expect(links()).toEqual([["Nilai profil risiko", `/settings/risk-profile?next=${encodeURIComponent("/recommendations/new")}`]]);
  });

  it("keeps what was typed when something went missing meanwhile", async () => {
    const { user, onboarding } = await open();
    await user.type(freeCash(), "500000");
    onboarding.risk.assessment = assess(answerAll(1), { reassessmentReasons: ["BASELINE_CHANGED"] });
    server.use(http.post("*/v1/recommendation-requests", ({ request }) => problem(request, 409, PROBLEM_CODES.profileIncomplete, "Incomplete.")));
    await user.click(send());
    expect(await screen.findByText(/perlu dinilai ulang/)).toBeVisible();
    expect(freeCash()).toHaveValue("500.000");
    expect(send()).toBeDisabled();
  });
});

describe("loading", () => {
  it("offers to try again", async () => {
    const { user } = await open({ first: [down("*/v1/goals")] });
    expect(await screen.findByRole("heading", { name: "Formulir belum dapat dimuat" })).toBeVisible();
    server.use(...onboardingHandlers(COMPLETE).handlers);
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByLabelText("Nominal")).toHaveValue("200.000");
  });
});

import { PROBLEM_CODES, ScenarioParametersSchema } from "@iuno/contracts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { formatDate } from "@/lib/format";
import { refreshLedger } from "@/lib/queries/portfolio";
import { expectNoAxeViolations } from "@/test/axe";
import { inMonths } from "@/test/goal-handlers";
import { problem } from "@/test/problems";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { bondTerms, holding, rupiah, scenarioHandlers, scenarioOptions, type Situation } from "@/test/scenario-handlers";
import { server } from "@/test/server";
import { readScenarioAddress } from "./scenario-address";
import Scenarios from "./scenarios";
import { describeChange, readForm, toForm } from "./scenario-values";

const record = recordRequests();

/** Spends 6 of the 10 million that come in each month, and invests 2. */
const PROFILE = {
  monthlyIncomeMinor: rupiah("10000000"), monthlyExpensesMinor: rupiah("6000000"), investableBudgetMinor: rupiah("2000000"),
  emergencyFundCurrentMinor: rupiah("18000000"), emergencyFundTargetMinor: rupiah("18000000"), requiredCashBufferMinor: rupiah("0"),
};
const HOUSE = { id: "00000000-0000-4000-8000-000000000501", name: "Uang muka rumah", target: "30000000", targetDate: inMonths(10), cash: "10000000" };
const SITUATION: Situation = {
  cash: "1000000",
  holdings: [holding(1, "Saham Nusantara", "equity", "10000000"), holding(2, "Dana Kas Nusantara", "money_market_fund", "4000000")],
  goals: [HOUSE], profile: PROFILE,
};

beforeEach(() => window.history.replaceState(null, "", "/portfolio/scenarios"));

async function open(changes: Partial<Situation> = {}, address = "") {
  window.history.replaceState(null, "", `/portfolio/scenarios${address}`);
  const { state, handlers } = scenarioHandlers({ ...SITUATION, ...changes });
  server.use(...handlers);
  const view = renderPage(<Scenarios />);
  await screen.findByRole("radiogroup", { name: "Bagaimana kalau…" });
  return { user: userEvent.setup(), state, ...view };
}

const status = () => screen.getByRole("status");
const said = (text: string | RegExp) => waitFor(() => expect(status()).toHaveTextContent(text));
const option = (name: string) => screen.getByRole("radio", { name });
const field = (name: string) => screen.getByRole("textbox", { name });
const table = (name: string) => within(screen.getByRole("table", { name }));
/** What a row says, with the present value first. */
const row = (name: string, header: RegExp) => table(name).getByRole("row", { name: header });
const values = (name: string, header: RegExp) => within(row(name, header)).getAllByRole("cell").map((cell) => cell.textContent!.replace(/^(Sekarang|Setelah simulasi|Perubahan)/, "").replace(/\s/g, " "));
const simulated = () => record.sent.map(({ body }) => body);

describe("choosing", () => {
  it("calculates nothing before something was chosen", async () => {
    const { container } = await open();
    expect(screen.getAllByRole("radio")).toHaveLength(8);
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    expect(screen.getByText(/^Pilih satu keadaan/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(record.sent).toEqual([]);
    await expectNoAxeViolations(container);
  });

  it("shows a ready-made scenario, which the address remembers", async () => {
    const { user, container } = await open();
    await user.click(option("Pasar jatuh"));
    await said("Harga saham turun 50%: nilai portofoliomu turun Rp 5.000.000 (33,33%).");
    expect(option("Pasar jatuh")).toBeChecked();
    expect(window.location.search).toBe("?scenario=market_crash");
    expect(simulated()).toEqual([scenarioOptions.presets.find(({ id }) => id === "market_crash")!.parameters]);
    expect(screen.queryByRole("textbox")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("can be chosen with the arrow keys", async () => {
    const { user } = await open({}, "?scenario=market_correction");
    await said(/turun 20%/);
    act(() => option("Koreksi pasar").focus());
    await user.keyboard("{ArrowRight>}");
    await said(/turun 50%/);
    expect(option("Pasar jatuh")).toHaveFocus();
    expect(option("Pasar jatuh")).toBeChecked();
    await user.keyboard("{/ArrowRight}");
  });

  it("opens what the address names, and ignores a name it does not know", async () => {
    const { unmount } = await open({}, "?scenario=income_loss");
    await said(/^Tidak ada pemasukan selama 3 bulan/);
    unmount();
    await open({}, "?scenario=moon_landing");
    expect(screen.getByText(/^Pilih satu keadaan/)).toBeInTheDocument();
  });

  it("starts a scenario of one's own from the one before", async () => {
    const { user } = await open({}, "?scenario=crisis");
    await said(/^Harga saham turun 40%, suku bunga naik 2 poin persentase, dan pemasukan turun 50% selama 6 bulan/);
    await user.click(option("Atur sendiri"));
    expect(await screen.findByRole("textbox", { name: "Harga saham turun" })).toHaveValue("40");
    expect(field("Suku bunga berubah")).toHaveValue("2");
    expect(field("Lama pemasukan hilang")).toHaveValue("6");
    expect(field("Budget investasi berubah")).toHaveValue("0");
    expect(window.location.search).toBe("?scenario=custom&rate=2&market=40&income=50&months=6");

    await user.click(option("Koreksi pasar"));
    await said(/^Harga saham turun 20%:/);
    expect(window.location.search).toBe("?scenario=market_correction");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("says that nothing changes when nothing does", async () => {
    await open({}, "?scenario=custom");
    await said("Belum ada yang diubah, jadi hasilnya sama dengan keadaan sekarang.");
    expect(screen.getByText("Tetap tercapai", { exact: false })).toBeInTheDocument();
  });
});

describe("a scenario of one's own", () => {
  it("calculates once the typing pauses, and keeps the figures in the address", async () => {
    const { user } = await open({}, "?scenario=custom");
    await said(/^Belum ada yang diubah/);
    record.sent.length = 0;
    await user.clear(field("Harga saham turun"));
    await user.type(field("Harga saham turun"), "12,5");
    await said(/^Harga saham turun 12,5%: nilai portofoliomu turun Rp\s1\.250\.000 \(8,33%\)/);
    expect(simulated()).toEqual([{ ...ScenarioParametersSchema.parse({}), marketDropPercent: "12.5" }]);
    expect(window.location.search).toBe("?scenario=custom&market=12.5");
  });

  it("can also be set with the sliders", async () => {
    await open({}, "?scenario=custom&rate=-1");
    const slider = screen.getByRole("slider", { name: "Geser suku bunga berubah" });
    expect(slider).toHaveValue("-1");
    expect(slider).toHaveAttribute("aria-valuetext", "-1 poin persentase");
    fireEvent.change(slider, { target: { value: "0.75" } });
    expect(field("Suku bunga berubah")).toHaveValue("0,75");
    await said(/^Suku bunga naik 0,75 poin persentase/);
  });

  it.each([
    ["Harga saham turun", "95", "Isi angka dari 0 sampai 90, paling banyak 2 angka di belakang koma."],
    ["Harga saham turun", "-5", "Isi angka dari 0 sampai 90, paling banyak 2 angka di belakang koma."],
    ["Suku bunga berubah", "5,5", "Isi angka dari -5 sampai 5, paling banyak 2 angka di belakang koma."],
    ["Suku bunga berubah", "1,234", "Isi angka dari -5 sampai 5, paling banyak 2 angka di belakang koma."],
    ["Pemasukan yang hilang", "banyak", "Isi angka dari 0 sampai 100, paling banyak 2 angka di belakang koma."],
    ["Lama pemasukan hilang", "25", "Isi jumlah bulan dari 1 sampai 24."],
    ["Lama pemasukan hilang", "1,5", "Isi jumlah bulan dari 1 sampai 24."],
    ["Budget investasi berubah", "-101", "Isi angka dari -100 sampai 200, paling banyak 2 angka di belakang koma."],
  ])("does not calculate %s with %s", async (name, typed, message) => {
    const { user, container } = await open({}, "?scenario=custom&market=20");
    await said(/^Harga saham turun 20%/);
    record.sent.length = 0;
    await user.clear(field(name));
    await user.type(field(name), typed);
    expect(field(name)).toBeInvalid();
    expect(field(name)).toHaveAccessibleDescription(expect.stringContaining(message));
    await said("Perbaiki isian yang ditandai untuk melihat hasilnya.");
    // Whatever was calculated on the way does not belong to what is typed now.
    expect(screen.queryByRole("table")).toBeNull();
    for (const body of simulated()) expect(ScenarioParametersSchema.safeParse(body).success).toBe(true);
    await expectNoAxeViolations(container);
  });

  it("points out what is wrong with an address, and calculates it once it is right", async () => {
    const { user } = await open({}, "?scenario=custom&market=300&months=x");
    expect(field("Harga saham turun")).toHaveValue("300");
    expect(field("Harga saham turun")).toBeInvalid();
    expect(field("Lama pemasukan hilang")).toBeInvalid();
    expect(record.sent).toEqual([]);
    await user.clear(field("Harga saham turun"));
    await user.type(field("Harga saham turun"), "30");
    await user.clear(field("Lama pemasukan hilang"));
    await user.type(field("Lama pemasukan hilang"), "2");
    await said(/^Harga saham turun 30%/);
    expect(window.location.search).toBe("?scenario=custom&market=30&months=2");
  });
});

describe("the outcome", () => {
  it("puts the present next to the simulation for everything", async () => {
    const { container } = await open({}, "?scenario=crisis");
    await said("Harga saham turun 40%, suku bunga naik 2 poin persentase, dan pemasukan turun 50% selama 6 bulan: nilai portofoliomu turun Rp 4.000.000 (26,66%), dan 1 tujuan tidak lagi tercapai tepat waktu.");
    const portfolio = screen.getByRole("region", { name: "Nilai portofolio" });
    expect(within(portfolio).getAllByRole("definition").map((figure) => figure.textContent!.replace(/\s/g, " "))).toEqual(["Rp 11.000.000", "Rp 15.000.000", "-Rp 4.000.000 (-26,66%)"]);
    expect(values("Perubahan per instrumen", /Saham Nusantara/)).toEqual(["Rp 10.000.000", "Rp 6.000.000", "-Rp 4.000.000"]);
    expect(row("Perubahan per instrumen", /Saham Nusantara/)).toHaveTextContent("Turun 40% karena pasar. Dampak suku bunga tidak dihitung untuk saham.");
    expect(row("Perubahan per instrumen", /Dana Kas/)).toHaveTextContent("Tidak terpengaruh skenario ini");

    // Loses 5 million each month: 2 were left over, 2 are not invested, and 1 comes from the emergency fund.
    expect(values("Dampak ke dana darurat", /^Pemasukan per bulan/)).toEqual(["Rp 10.000.000", "Rp 5.000.000"]);
    expect(values("Dampak ke dana darurat", /^Investasi per bulan/)).toEqual(["Rp 2.000.000", "Rp 0"]);
    expect(values("Dampak ke dana darurat", /^Diambil dari dana darurat/)).toEqual(["Rp 0", "Rp 1.000.000"]);
    expect(values("Dampak ke dana darurat", /^Dana darurat/)).toEqual(["Rp 18.000.000", "Rp 12.000.000"]);
    expect(values("Dampak ke dana darurat", /^Cukup untuk/)).toEqual(["3 bulan", "2 bulan"]);

    const house = screen.getByRole("article", { name: "Uang muka rumah" });
    expect(house).toHaveTextContent(new RegExp(`Tidak lagi tercapai pada ${formatDate(HOUSE.targetDate)}\\. Kurang Rp\\s12\\.000\\.000\\.`));
    expect(values("Dampak ke Uang muka rumah", /^Terkumpul\s?Menurut/)).toEqual(["Rp 10.000.000 (33,33%)", "Rp 10.000.000 (33,33%)"]);
    expect(values("Dampak ke Uang muka rumah", /^Terkumpul pada/)).toEqual(["Rp 30.000.000", "Rp 18.000.000"]);
    expect(values("Dampak ke Uang muka rumah", /^Kekurangan/)).toEqual(["Rp 0", "Rp 12.000.000"]);

    const eligibility = screen.getByRole("region", { name: "Kelayakan membeli" });
    expect(values("Dampak ke kelayakan", /^Bisa diinvestasikan/)).toEqual(["Rp 2.000.000", "Rp 0"]);
    expect(values("Dampak ke kelayakan", /^Yang boleh/)).toEqual(["Semua kelas aset", "Belum ada"]);
    expect(eligibility).toHaveTextContent("Tidak ada budget investasi yang tersisa");
    expect(eligibility).not.toHaveTextContent("sudah berlaku sekarang");
    await expectNoAxeViolations(container);
  });

  it("has the same figures as a table", async () => {
    const { user, container } = await open({}, "?scenario=market_correction");
    await said(/turun 20%/);
    const chart = screen.getByRole("list", { name: "Nilai per kelas aset" });
    expect(within(chart).getAllByRole("listitem")[0]).toHaveTextContent(/^SahamSekarang: Rp\s10\.000\.000, 66,66%Setelah simulasi: Rp\s8\.000\.000, 61,53%$/);
    // The longest bar is the largest value of both sides.
    expect([...chart.querySelectorAll<HTMLElement>("li:first-child i")].map(({ style }) => style.width)).toEqual(["100%", "80%"]);
    await user.click(screen.getByRole("button", { name: "Tampilkan sebagai tabel" }));
    expect(screen.queryByRole("list", { name: "Nilai per kelas aset" })).toBeNull();
    expect(values("Nilai per kelas aset", /^Saham/)).toEqual(["Rp 10.000.000", "66,66%", "Rp 8.000.000", "61,53%"]);
    expect(table("Nilai per kelas aset").getAllByRole("rowheader").map((header) => header.textContent)).toEqual(["Saham", "Reksa dana pasar uang", "Kas"]);
    await expectNoAxeViolations(container);
  });

  it("names the assumptions that matter for the scenario", async () => {
    const { user } = await open({}, "?scenario=market_correction");
    await said(/turun 20%/);
    const assumptions = () => screen.getByRole("complementary", { name: "Asumsi yang dipakai" });
    expect(assumptions()).toHaveTextContent("Ini simulasi, bukan perkiraan.");
    expect(assumptions()).toHaveTextContent("Obligasi negara10%");
    expect(assumptions()).toHaveTextContent("scenario-v1");
    expect(within(assumptions()).queryByRole("heading", { name: "Kalau suku bunga berubah" })).toBeNull();
    await user.click(option("Kehilangan pemasukan"));
    await said(/^Tidak ada pemasukan/);
    expect(within(assumptions()).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Kalau pemasukan hilang", "Tujuan"]);
  });

  it("works without any holdings", async () => {
    const { container } = await open({ holdings: [], cash: "0", goals: [] }, "?scenario=market_crash");
    await said(/^Harga saham turun 50%: nilai portofoliomu tidak berubah\.$/);
    expect(screen.getByRole("link", { name: "Catat transaksi" })).toHaveAttribute("href", "/portfolio?add=transaction");
    expect(screen.queryByRole("table", { name: "Perubahan per instrumen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tampilkan sebagai tabel" })).toBeNull();
    expect(screen.getByText(/^Belum ada tujuan yang aktif/)).toBeInTheDocument();
    // The emergency fund does not need any.
    expect(screen.getByRole("table", { name: "Dampak ke dana darurat" })).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("says what is missing for a bond without a duration", async () => {
    const { container } = await open({
      holdings: [holding(1, "ORI030", "government_bond", "5000000"), holding(2, "FR0100", "government_bond", "3000000", bondTerms(inMonths(60))), holding(3, "Dana Obligasi", "bond_fund", "1000000")],
    }, "?scenario=rate_up");
    await said(/^Suku bunga naik 1 poin persentase: nilai portofoliomu turun/);
    expect(screen.getByRole("note")).toHaveTextContent(/^Dampak suku bunga ke Rp\s6\.000\.000 dari portofoliomu tidak dapat dihitung\./);

    const unknown = row("Perubahan per instrumen", /ORI030/);
    expect(unknown).toHaveTextContent("Dampak suku bunga tidak dapat dihitung. Belum diisi: kupon, jadwal kupon, jatuh tempo, dan pokok per unit.");
    expect(within(unknown).getByRole("link", { name: "Lengkapi datanya" })).toHaveAttribute("href", expect.stringMatching(/^\/explore\/0/));
    expect(values("Perubahan per instrumen", /ORI030/)).toEqual(["Rp 5.000.000", "Rp 5.000.000", "Rp 0"]);
    expect(row("Perubahan per instrumen", /FR0100/)).toHaveTextContent(/Turun 4,\d+% karena suku bunga, dengan durasi 4,\d+ tahun\./);
    // Nothing the user fills in would help here.
    const fund = row("Perubahan per instrumen", /Dana Obligasi/);
    expect(fund).toHaveTextContent("Iuno belum punya sumber datanya");
    expect(within(fund).queryByRole("link", { name: "Lengkapi datanya" })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("leaves out what needs a financial profile, and says where to fill it in", async () => {
    const { container } = await open({ profile: null }, "?scenario=income_loss");
    await said(/^Tidak ada pemasukan selama 3 bulan/);
    expect(screen.getByRole("link", { name: "Isi kondisi keuangan" })).toHaveAttribute("href", "/settings/finances");
    expect(screen.queryByRole("table", { name: "Dampak ke dana darurat" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Dampak ke kelayakan" })).toBeNull();
    const house = screen.getByRole("article", { name: "Uang muka rumah" });
    expect(house).toHaveTextContent("Isi kondisi keuanganmu untuk melihat apakah target ini tercapai tepat waktu.");
    expect(table("Dampak ke Uang muka rumah").queryByRole("row", { name: /tanggal target/ })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("tells when the emergency fund runs out", async () => {
    await open({ profile: { ...PROFILE, emergencyFundCurrentMinor: rupiah("9000000") } }, "?scenario=income_loss");
    await said(/^Tidak ada pemasukan/);
    // 10 million are gone each month: 2 were left over, 2 are not invested, 6 come from the fund.
    expect(screen.getByRole("region", { name: "Dana darurat" })).toHaveTextContent(/Dana daruratmu habis setelah 1 bulan, dan pengeluaran Rp\s9\.000\.000 belum tertutup\./);
    expect(values("Dampak ke dana darurat", /^Cukup untuk/)).toEqual(["1,5 bulan", "0 bulan"]);
    const eligibility = screen.getByRole("region", { name: "Kelayakan membeli" });
    expect(eligibility).toHaveTextContent("Dana daruratmu di bawah 1 bulan pengeluaran, jadi Iuno akan menyarankan mengisinya dulu.");
  });

  it.each([
    ["overdue", { targetDate: inMonths(-1) }, /^Tanggal targetnya sudah lewat/],
    ["out of reach with and without it", { target: "90000000" }, /^Tidak tercapai pada .*, dengan atau tanpa skenario ini\. Kurangnya Rp\s58\.000\.000\.$/],
    ["in reach because of it", { target: "31000000" }, /^Jadi tercapai pada /],
  ])("judges a goal that is %s", async (_case, changes, verdict) => {
    await open({ goals: [{ ...HOUSE, ...changes }] }, "?scenario=custom&contribution=10");
    await said(/^Budget investasi naik 10%/);
    expect(screen.getByText(verdict)).toBeInTheDocument();
  });

  it("shows how the money of a goal falls with what it bought", async () => {
    await open({ goals: [{ ...HOUSE, cash: "2000000", bought: { 1: "8000000" } }] }, "?scenario=market_correction");
    await said(/turun 20%/);
    expect(values("Dampak ke Uang muka rumah", /^Terkumpul\s?Menurut/)).toEqual(["Rp 10.000.000 (33,33%)", "Rp 8.400.000 (28%)"]);
    expect(values("Dampak ke Uang muka rumah", /^Kontribusi/)).toEqual(["Rp 2.000.000", "Rp 2.160.000"]);
  });

  it("marks a class above the limit of the user", async () => {
    await open({ maxAssetClassExposure: { equity: "60", money_market_fund: "30" } }, "?scenario=market_correction");
    await said(/turun 20%/);
    const eligibility = screen.getByRole("region", { name: "Kelayakan membeli" });
    expect(eligibility).toHaveTextContent("Porsi saham menjadi 61,53%, melebihi batasmu 60%. Sekarang 66,66%, juga sudah melebihi.");
    expect(eligibility).toHaveTextContent("Porsi reksa dana pasar uang menjadi 30,76%, melebihi batasmu 30%.");
    expect(eligibility).not.toHaveTextContent("Sekarang 26,66%");
  });
});

describe("loading and failing", () => {
  it("offers another try when the options do not load", async () => {
    let fails = true;
    server.use(http.get("*/v1/scenarios", ({ request }) => fails ? problem(request, 500, PROBLEM_CODES.internalServerError, "Something went wrong.") : undefined), ...scenarioHandlers(SITUATION).handlers);
    renderPage(<Scenarios />);
    expect(await screen.findByRole("heading", { name: "Simulasi belum dapat dimuat" })).toBeInTheDocument();
    fails = false;
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("radiogroup")).toBeInTheDocument();
  });

  it("offers another try when the calculation fails, without figures of another scenario", async () => {
    const { user } = await open({}, "?scenario=market_correction");
    await said(/turun 20%/);
    let fails = true;
    server.use(http.post("*/v1/scenarios", ({ request }) => fails ? problem(request, 503, PROBLEM_CODES.serviceUnavailable, "Unavailable.") : undefined));
    await user.click(option("Pasar jatuh"));
    expect(await screen.findByRole("heading", { name: "Simulasi belum dapat dihitung" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(status()).toBeEmptyDOMElement();
    fails = false;
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await said(/turun 50%/);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("marks the result of before as old while the next one is calculated", async () => {
    const { user, container } = await open({}, "?scenario=market_correction");
    await said(/turun 20%/);
    server.use(http.post("*/v1/scenarios", async () => { await delay("infinite"); }));
    await user.click(option("Pasar jatuh"));
    await waitFor(() => expect(option("Pasar jatuh")).toBeChecked());
    expect(status()).toBeEmptyDOMElement();
    expect(container.querySelector("[aria-busy=true]")).toContainElement(screen.getByRole("table", { name: "Perubahan per instrumen" }));
  });

  it("calculates again after a transaction", async () => {
    const { state, queryClient } = await open({}, "?scenario=market_correction");
    await said(/turun Rp\s2\.000\.000/);
    state.situation = { ...SITUATION, holdings: [holding(1, "Saham Nusantara", "equity", "20000000")] };
    await act(() => refreshLedger(queryClient));
    await said(/turun Rp\s4\.000\.000/);
  });
});

describe("the values", () => {
  const { limits } = scenarioOptions;
  const form = toForm(ScenarioParametersSchema.parse({}));

  it("reads signs and commas as people type them", () => {
    expect(readForm({ ...form, rateChange: " −1,25 ", contributionChangePercent: "+50" }, limits).parameters).toMatchObject({ rateChange: "-1.25", contributionChangePercent: "50" });
    expect(readForm({ ...form, rateChange: "", marketDropPercent: "0,00", contributionChangePercent: "-0" }, limits)).toEqual({ errors: {}, parameters: ScenarioParametersSchema.parse({}) });
    expect(readForm({ ...form, incomeDropMonths: "" }, limits).parameters).toBeNull();
  });

  it.each([
    [{}, null],
    [{ contributionChangePercent: "-100" }, "Investasi bulanan berhenti"],
    [{ contributionChangePercent: "25", rateChange: "-0.5" }, "Suku bunga turun 0,5 poin persentase dan budget investasi naik 25%"],
    [{ incomeDropPercent: "100", incomeDropMonths: 1 }, "Tidak ada pemasukan selama 1 bulan"],
  ])("describes %j", (parameters, text) => {
    expect(describeChange(ScenarioParametersSchema.parse(parameters))).toBe(text);
  });

  it("reads an address without a scenario as nothing chosen", () => {
    expect(readScenarioAddress(new URLSearchParams("market=20"))).toEqual({ choice: null, form: { ...form, marketDropPercent: "20" } });
  });
});

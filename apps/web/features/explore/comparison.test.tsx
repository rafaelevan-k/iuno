import type { Instrument } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { comparisonHandler, type Metrics } from "@/test/comparison-handlers";
import { shiftDate } from "@/test/dates";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { renderPage } from "@/test/render";
import { choose } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { readComparedIds } from "./compared-ids";
import Comparison from "./comparison";
import Explore from "./explore";

const requests = recordRequests();
const id = (number: number) => `00000000-0000-4000-8000-0000000003${String(number).padStart(2, "0")}`;
const checked = { source: "Prospektus 2026", verifiedOn: "2026-12-01" };
const free = { percent: "0", fixed: "0", minimum: "0" };
const price = (daysAgo: number) => ({ unitPrice: "1500", asOf: `${shiftDate(-daysAgo)}T09:00:00.000Z`, source: "Situs manajer investasi", quality: "valid" as const });

const fund = (number: number, name: string, changes: Parameters<typeof makeInstrument>[0] = {}) => makeInstrument({
  id: id(number), name, symbol: `D${number}`, assetClass: "equity_fund", category: "Saham campuran", benchmark: "IHSG", horizonMonthsMinimum: 60, riskLevel: 5,
  fees: { buy: free, sell: { ...free, percent: "1" }, annualPercent: "2.5" }, liquidity: { access: "daily", settlementDays: 5, lockUpMonths: 0, notes: null },
  minimumOrder: "10000", minimumPurchase: "10000", lotSize: "0.0001", price: price(1), metadata: checked, ...changes,
});
const alpha = fund(1, "Dana Alfa");
const beta = fund(2, "Dana Beta");
const gamma = fund(3, "Dana Gama");
const delta = fund(4, "Dana Delta");
const bond = makeInstrument({ id: id(9), name: "Obligasi Ritel", symbol: null, assetClass: "government_bond", issuerOrManager: "Pemerintah" });

const open = (...ids: string[]) => window.history.replaceState(null, "", `/explore/compare${ids.length > 0 ? `?ids=${ids.join(",")}` : ""}`);
const settled = () => waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());

async function renderComparison(instruments: Instrument[], metrics: Record<string, Metrics> = {}) {
  const api = instrumentHandlers(instruments);
  server.use(comparisonHandler(api.state, metrics), ...api.handlers);
  const user = userEvent.setup();
  const view = renderPage(<><Comparison /><Toaster /></>);
  await settled();
  return { user, state: api.state, ...view };
}
const table = () => within(screen.getByRole("table", { name: "Perbandingan instrumen" }));
const columns = () => table().getAllByRole("columnheader").map((header) => within(header).getByRole("link").textContent);
/** What a row says about each instrument. */
const cells = (label: RegExp | string) => within(table().getByRole("rowheader", { name: label }).closest("tr")!).getAllByRole("cell").map((cell) => cell.textContent);
const notes = () => within(screen.getByRole("region", { name: "Yang perlu diperhatikan" })).getAllByRole("listitem").map((item) => item.textContent);

beforeEach(() => { open(); });
afterEach(() => { vi.unstubAllGlobals(); act(() => { toast.dismiss(); }); });

describe("the address", () => {
  it.each([
    [null, []],
    ["", []],
    [`${id(1)},${id(2)}`, [id(1), id(2)]],
    [`${id(1)}, ${id(1).toUpperCase()},`, [id(1)]],
    ["bukan-id", null],
    [`${id(1)},bukan-id`, null],
    [[1, 2, 3, 4, 5].map(id).join(","), null],
  ])("reads %s", (param, expected) => {
    expect(readComparedIds(param)).toEqual(expected);
  });
});

describe("a comparison", () => {
  it("puts the same facts next to each other, in the order of the address", async () => {
    open(beta.id, alpha.id);
    const { container } = await renderComparison([alpha, { ...beta, riskLevel: 6 }], {
      [alpha.id]: { return_1y: "8.2512", volatility_1y: "12.4", max_drawdown_1y: "-9.75", excess_return_1y: "1.2", annual_cost: "2.5" },
      [beta.id]: { return_1y: "-3.1", volatility_1y: "20", max_drawdown_1y: "-18", excess_return_1y: "-0.4", annual_cost: "2.5" },
    });
    expect(columns()).toEqual(["Dana Beta", "Dana Alfa"]);
    expect(cells(/^Tingkat risiko/)).toEqual(["6 dari 7", "5 dari 7"]);
    expect(cells("Return 1 tahun")).toEqual(["-3,1% per tahun", "8,25% per tahun"]);
    expect(cells(/^Penurunan terdalam, 1 tahun/)).toEqual(["-18%", "-9,75%"]);
    expect(cells("Selisih dengan tolok ukur, 1 tahun")).toEqual(["-0,4 poin persentase", "+1,2 poin persentase"]);
    expect(cells("Jual")).toEqual(["1%", "1%"]);
    expect(cells("Uang diterima")).toEqual(["5 hari kerja", "5 hari kerja"]);
    expect(cells("Minimum pembelian")).toEqual(["Rp\u00a010.000", "Rp\u00a010.000"]);
    expect(table().getAllByRole("rowheader").map((header) => header.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^Hasil di masa lalu.*Tidak menjamin/)]));
    expect(screen.queryByRole("region", { name: "Yang perlu diperhatikan" })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("never calls one of them the best", async () => {
    open(alpha.id, beta.id);
    await renderComparison([alpha, beta], { [alpha.id]: { return_1y: "50" }, [beta.id]: { return_1y: "1" } });
    expect(table().queryByText(/terbaik|pemenang|unggul|disarankan/i)).toBeNull();
    // Nor does a color: both returns look the same.
    const [first, second] = ["50% per tahun", "1% per tahun"].map((text) => table().getByText(text));
    expect(first!.className).toBe(second!.className);
  });

  it("says why something is missing, and never shows zero", async () => {
    open(alpha.id, beta.id);
    await renderComparison([alpha, fund(2, "Dana Beta", { fees: null, riskLevel: null, minimumOrder: null, minimumPurchase: null, liquidity: null, price: null, metadata: { source: null, verifiedOn: null } })], {
      [alpha.id]: { return_3y: { code: "short_history", neededFrom: "2023-12-22", firstPriceOn: "2025-03-03" }, volatility_1y: { code: "sparse_prices", neededFrom: "2025-12-22" }, excess_return_1y: { code: "unknown_benchmark" }, trading_cost: { code: "depends_on_amount" } },
      [beta.id]: { return_3y: { code: "no_price" }, volatility_1y: { code: "no_price" }, excess_return_1y: { code: "no_price" }, trading_cost: { code: "missing_facts", facts: ["fees", "annualPercent"] } },
    });
    expect(cells(/^Return 3 tahun/)).toEqual(["Tidak tersediaHarganya baru ada sejak 3 Mar 2025", "Tidak tersediaBelum ada harga"]);
    expect(cells(/^Naik turun harga, 1 tahun/)[0]).toBe("Tidak tersediaHarganya terlalu jarang dicatat sejak 22 Des 2025");
    expect(cells("Selisih dengan tolok ukur, 1 tahun")[0]).toBe("Tidak tersediaTolok ukurnya belum ada di katalog");
    expect(cells("Beli dan jual digabung")).toEqual(["Tidak tersediaTergantung nominal, karena ada biaya tetap atau minimum", "Tidak tersediaBelum diisi: biaya dan biaya pengelolaan"]);
    expect(cells(/^Tingkat risiko/)[1]).toBe("Belum diketahuiData instrumen ini belum diperiksa");
    expect(cells("Minimum pembelian")[1]).toBe("Belum diketahuiMinimum pesanannya belum diisi");
    expect(cells("NAB terakhir")[1]).toBe("Belum ada harga pasar");
  });

  it("explains that everything stops where the first runs out of prices", async () => {
    open(alpha.id, beta.id);
    await renderComparison([alpha, fund(2, "Dana Beta", { price: { ...price(1), asOf: "2026-11-28T09:00:00.000Z" } })]);
    expect(notes()).toEqual(["Harga Dana Beta baru sampai 28 Nov 2026. Semua hitungan berhenti di tanggal itu supaya rentang waktunya sama."]);
    expect(screen.getByText(/^Semua hitungan berakhir di/)).toHaveTextContent(/28 Nov 2026\. Awal periodenya bisa bergeser/);
  });

  it("warns when they are meant for something else, and still compares", async () => {
    open(alpha.id, beta.id);
    await renderComparison([alpha, fund(2, "Dana Beta", { category: "Indeks", benchmark: null, horizonMonthsMinimum: 12 })]);
    expect(notes()).toEqual([
      expect.stringMatching(/^Kategorinya berbeda\./),
      "Tolok ukur Dana Beta belum diketahui, jadi Iuno belum bisa memastikan perbandingannya sepadan.",
      expect.stringMatching(/^Jangka waktunya jauh berbeda, dari 1 tahun sampai 5 tahun\./),
    ]);
    expect(columns()).toEqual(["Dana Alfa", "Dana Beta"]);
  });

  it("shows bonds by their terms, and shares by what a company needs", async () => {
    const bonds = [bond, { ...bond, id: id(10), name: "Obligasi Panjang", couponRate: "6.625" }];
    open(...bonds.map((item) => item.id));
    const view = await renderComparison(bonds, { [bond.id]: { yield_to_maturity: "6.8373", duration: "2.5829", rate_rise_effect: "-2.5327" } });
    expect(cells(/^Yield to maturity/)[0]).toBe("6,84% per tahun");
    expect(cells(/^Durasi/)[0]).toBe("2,58 tahun");
    expect(cells(/^Kalau bunga naik/)[0]).toBe("-2,53%");
    expect(cells("Kupon per tahun")[1]).toBe("6,625%");
    expect(table().queryByRole("rowheader", { name: "Kategori" })).toBeNull();
    expect(screen.getByText(/^Belum ada harga untuk instrumen ini/)).toBeInTheDocument();
    view.unmount();

    const shares = [1, 2].map((number) => fund(number, `Saham ${number}`, { assetClass: "equity", category: "Perbankan" }));
    open(...shares.map((item) => item.id));
    await renderComparison(shares, { [id(1)]: { price_to_earnings: { code: "no_source" } } });
    expect(cells(/^Harga dibanding laba/)[0]).toBe("Tidak tersediaIuno belum punya sumber datanya");
    expect(table().getByRole("rowheader", { name: "Sektor" })).toBeInTheDocument();
    expect(table().queryByRole("rowheader", { name: /^Pengelolaan per tahun/ })).toBeNull();
  });

  it("keeps the names of the rows in view and lets the keyboard scroll", async () => {
    open(alpha.id, beta.id);
    await renderComparison([alpha, beta]);
    expect(screen.getByRole("region", { name: "Perbandingan instrumen" })).toHaveAttribute("tabindex", "0");
    for (const header of table().getAllByRole("rowheader")) expect(header).toHaveClass("sticky", "left-0");
  });
});

describe("what cannot be compared", () => {
  it("refuses different asset classes and lets one go", async () => {
    open(alpha.id, bond.id, beta.id);
    const { user, container } = await renderComparison([alpha, beta, bond]);
    const refused = within(screen.getByRole("region", { name: "Belum bisa dibandingkan" }));
    expect(refused.getByText(/^Kelas asetnya berbeda\./)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salin tautan" })).toBeNull();
    // Another bond would not help either.
    expect(screen.queryByRole("combobox")).toBeNull();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Keluarkan Obligasi Ritel dari perbandingan" }));
    await settled();
    expect(columns()).toEqual(["Dana Alfa", "Dana Beta"]);
    expect(window.location.search).toBe(`?ids=${alpha.id},${beta.id}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("does not ask the API about an address that makes no sense", async () => {
    window.history.replaceState(null, "", "/explore/compare?ids=bukan-id");
    const { user, container } = await renderComparison([alpha, beta]);
    expect(screen.getByRole("heading", { name: "Tautannya tidak bisa dibaca" })).toBeInTheDocument();
    expect(requests.loaded.some((path) => path.includes("/compare"))).toBe(false);
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Pilih dari awal" }));
    expect(await screen.findByRole("combobox", { name: "Tambah instrumen" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("goes on without an instrument that is gone, and frees its place", async () => {
    open(alpha.id, id(50), beta.id, gamma.id);
    const { user } = await renderComparison([alpha, beta, gamma, delta]);
    expect(notes()).toEqual(["1 instrumen dari tautan ini tidak ada di katalog, jadi tidak ikut dibandingkan."]);
    await choose(user, "Tambah instrumen", "Dana Delta (D4)");
    await waitFor(() => expect(columns()).toEqual(["Dana Alfa", "Dana Beta", "Dana Gama", "Dana Delta"]));
    expect(window.location.search).toBe(`?ids=${[alpha, beta, gamma, delta].map((item) => item.id).join(",")}`);
  });

  it("says so when the only instrument of the address is gone", async () => {
    open(id(50));
    const { user } = await renderComparison([alpha, beta]);
    expect(await screen.findByText(/^Instrumen dari tautan ini tidak ada di katalog/)).toBeInTheDocument();
    await choose(user, "Tambah instrumen", "Dana Alfa (D1)");
    expect(window.location.search).toBe(`?ids=${alpha.id}`);
  });
});

describe("choosing", () => {
  it("starts with one and only offers the same asset class", async () => {
    open(alpha.id);
    const { user } = await renderComparison([alpha, beta, bond]);
    expect(await screen.findByRole("link", { name: "Dana Alfa" })).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Tambah instrumen" }));
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["Dana Beta (D2)"]);
    await user.click(screen.getByRole("option", { name: "Dana Beta (D2)" }));
    await waitFor(() => expect(columns()).toEqual(["Dana Alfa", "Dana Beta"]));
    expect(screen.getByText(/^Tidak ada reksa dana saham lain di katalogmu\./)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("stops at four", async () => {
    open(alpha.id, beta.id, gamma.id);
    const { user } = await renderComparison([alpha, beta, gamma, delta]);
    await choose(user, "Tambah instrumen", "Dana Delta (D4)");
    await waitFor(() => expect(columns()).toHaveLength(4));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(/^Sudah 4 instrumen\./)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("keeps the table while another instrument is loaded", async () => {
    open(alpha.id, beta.id);
    const { user } = await renderComparison([alpha, beta, gamma]);
    server.use(http.get("*/v1/instruments/compare", async () => { await delay("infinite"); }));
    await choose(user, "Tambah instrumen", "Dana Gama (D3)");
    expect(columns()).toEqual(["Dana Alfa", "Dana Beta"]);
    expect(document.querySelector("[aria-busy='true']")).not.toBeNull();
  });

  it("can be tried again after a failure", async () => {
    open(alpha.id, beta.id);
    const api = instrumentHandlers([alpha, beta]);
    server.use(http.get("*/v1/instruments/compare", () => HttpResponse.error()), ...api.handlers);
    const user = userEvent.setup();
    renderPage(<Comparison />);
    expect(await screen.findByRole("heading", { name: "Perbandingan belum dapat dimuat" }, { timeout: 5_000 })).toBeInTheDocument();
    server.use(comparisonHandler(api.state));
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(columns()).toEqual(["Dana Alfa", "Dana Beta"]));
  });

  it("copies the address, and says so when the browser does not allow it", async () => {
    open(alpha.id, beta.id);
    const { user } = await renderComparison([alpha, beta]);
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValueOnce().mockRejectedValueOnce(new Error("not allowed"));
    await user.click(screen.getByRole("button", { name: "Salin tautan" }));
    expect(await screen.findByText("Tautan tersalin")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`http://localhost:3000/explore/compare?ids=${alpha.id},${beta.id}`);
    await user.click(screen.getByRole("button", { name: "Salin tautan" }));
    expect(await screen.findByText("Tautan belum tersalin")).toBeInTheDocument();
  });
});

describe("choosing in the catalog", () => {
  async function renderCatalog(instruments: Instrument[]) {
    window.history.replaceState(null, "", "/explore");
    const api = instrumentHandlers(instruments);
    server.use(...api.handlers);
    const user = userEvent.setup();
    const view = renderPage(<Explore />);
    await settled();
    return { user, ...view };
  }
  const box = (name: string) => screen.getByRole("checkbox", { name: `Bandingkan ${name}` });

  it("collects instruments of one class, also from several searches", async () => {
    const { user, container } = await renderCatalog([alpha, beta, bond]);
    expect(screen.queryByRole("region", { name: "Pilihan untuk dibandingkan" })).toBeNull();
    await user.click(box("Dana Alfa"));
    const bar = within(screen.getByRole("region", { name: "Pilihan untuk dibandingkan" }));
    expect(bar.getByRole("status")).toHaveTextContent("Dana AlfaPilih paling sedikit satu reksa dana saham lagi.");
    expect(bar.queryByRole("link")).toBeNull();
    expect(box("Obligasi Ritel")).toBeDisabled();
    expect(box("Dana Beta")).toBeEnabled();
    await user.click(box("Dana Beta"));
    expect(bar.getByRole("link", { name: "Bandingkan 2" })).toHaveAttribute("href", `/explore/compare?ids=${alpha.id},${beta.id}`);
    await expectNoAxeViolations(container);

    await user.click(box("Dana Alfa"));
    expect(bar.getByRole("status")).toHaveTextContent(/^Dana Beta/);
    await user.click(bar.getByRole("button", { name: "Batal" }));
    expect(box("Dana Beta")).not.toBeChecked();
    expect(box("Obligasi Ritel")).toBeEnabled();
    expect(screen.getByRole("heading", { name: "Daftar instrumen" })).toHaveFocus();
  });

  it("takes no more than four, but lets one go", async () => {
    const { user } = await renderCatalog([alpha, beta, gamma, delta, fund(5, "Dana Epsilon")]);
    for (const name of ["Dana Alfa", "Dana Beta", "Dana Gama", "Dana Delta"]) await user.click(box(name));
    expect(box("Dana Epsilon")).toBeDisabled();
    expect(box("Dana Alfa")).toBeEnabled();
    await user.click(box("Dana Alfa"));
    expect(box("Dana Epsilon")).toBeEnabled();
  });
});

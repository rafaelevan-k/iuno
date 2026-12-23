import type { Instrument, PriceSnapshot } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { shiftDate } from "@/test/dates";
import { expectNoAxeViolations } from "@/test/axe";
import { summary } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { makePrice, priceHandlers } from "@/test/price-handlers";
import { problem } from "@/test/problems";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import InstrumentDetail from "./instrument-detail";
import { toPoints } from "./price-history";

// The drawing itself has no size here; it is checked in a real browser.
vi.mock("@/components/charts/time-chart", () => ({ default: ({ points, label }: { points: unknown[]; label: string }) => <div role="img" aria-label={label}>{points.length} titik</div> }));

const requests = recordRequests();
const checked = { source: "Prospektus 2026", verifiedOn: "2026-12-01" };
const day = (daysAgo: number) => shiftDate(-daysAgo);
const priceOn = (daysAgo: number, unitPrice: string, quality: "valid" | "stale" | "warning" = "valid") => ({ unitPrice, asOf: `${day(daysAgo)}T09:00:00.000Z`, source: "Situs manajer investasi", quality });
const free = { percent: "0", fixed: "0", minimum: "0" };

const fund = makeInstrument({
  minimumOrder: "10000", minimumPurchase: "10000", lotSize: "0.0001", fees: { buy: free, sell: { percent: "1", fixed: "0", minimum: "5000" }, annualPercent: "1.5" },
  riskLevel: 1, horizonMonthsMinimum: 0, liquidity: { access: "daily", settlementDays: 2, lockUpMonths: 0, notes: "Batas jam 12 siang" }, category: "Pasar uang", benchmark: "Bunga deposito",
  price: priceOn(1, "1618.67"), metadata: checked,
});
const bond = makeInstrument({ id: "00000000-0000-4000-8000-000000000203", name: "Obligasi Ritel", symbol: null, assetClass: "government_bond", issuerOrManager: "Pemerintah", couponRate: "6.25", couponsPerYear: 12, faceValue: "1000000", maturityDate: "2030-05-15", metadata: checked });

async function open(instrument: Instrument, options: Parameters<typeof priceHandlers>[1] = {}) {
  const catalog = instrumentHandlers([instrument]);
  const prices = priceHandlers(catalog.state, options);
  // The API values a holding with the latest price.
  const value = http.get("*/v1/portfolio/summary", () => {
    const { price } = catalog.state.instruments[0]!;
    const holding = summary.holdings[0]!;
    return HttpResponse.json({ ...summary, holdings: [{ ...holding, currentValue: price?.unitPrice === "2000" ? "262560.80" : holding.currentValue }] });
  });
  server.use(value, ...prices.handlers, ...catalog.handlers);
  const user = userEvent.setup();
  const view = renderPage(<><InstrumentDetail id={instrument.id} /><Toaster /></>);
  await screen.findByRole("heading", { level: 1, name: instrument.name });
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, state: prices.state, ...view };
}
const history = (...prices: [daysAgo: number, unitPrice: string][]): PriceSnapshot[] => prices.map(([daysAgo, unitPrice]) => makePrice(fund.id, day(daysAgo), unitPrice));
const panel = (name: string) => within(screen.getByRole("region", { name }));

async function fillPrice(user: ReturnType<typeof userEvent.setup>, price: string, source = "Situs bank kustodian") {
  await user.click(screen.getByRole("button", { name: /^Catat (NAB|harga)/ }));
  const form = dialog();
  await user.type(form.getByLabelText(/per unit$/), price);
  await user.clear(form.getByLabelText("Sumber"));
  if (source) await user.type(form.getByLabelText("Sumber"), source);
  return form;
}

afterEach(() => { act(() => { toast.dismiss(); }); });

describe("prices", () => {
  it("draws the history and gives the same prices as a table", async () => {
    const { user, container } = await open(fund, { history: history([1, "1618.67"], [2, "1617.5"], [30, "1600"]) });
    expect(panel("NAB").getByText("Rp 1.618,67")).toBeInTheDocument();
    expect(panel("NAB").getByText("Terkini")).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: /^NAB per unit Test Money Market Fund.*terakhir Rp\s1\.618,67$/ })).toHaveTextContent("3 titik");
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Tampilkan sebagai tabel" }));
    const rows = within(screen.getByRole("table", { name: "Riwayat harga" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]!.textContent?.replace(/\s/g, " "))).toEqual(["Rp 1.618,67", "Rp 1.617,50", "Rp 1.600"]);
    expect(screen.queryByRole("img", { name: /^NAB/ })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("asks for a longer history when another range is chosen", async () => {
    const { user } = await open(fund, { history: history([1, "1618.67"], [2, "1617.5"], [500, "1500"]) });
    expect(await screen.findByRole("img", { name: /^NAB/ })).toHaveTextContent("2 titik");
    await user.click(screen.getByRole("button", { name: "Semua" }));
    await waitFor(() => expect(screen.getByRole("img", { name: /^NAB/ })).toHaveTextContent("3 titik"));
    expect(screen.getByRole("button", { name: "Semua" })).toHaveAttribute("aria-pressed", "true");
  });

  it("writes one price out instead of drawing a line through nothing", async () => {
    await open(fund, { history: history([1, "1618.67"]) });
    expect(await screen.findByText(/^Baru ada satu harga/)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Riwayat harga" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /^NAB/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tampilkan sebagai tabel" })).toBeNull();
  });

  it("says that there is no price, and never shows zero", async () => {
    const { user, container } = await open({ ...fund, price: null });
    expect(panel("NAB").getByText("Belum ada harga pasar")).toBeInTheDocument();
    expect(panel("NAB").queryByText(/Rp/)).toBeNull();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Catat harga pertama" }));
    expect(dialog().getByRole("heading", { name: "Catat NAB" })).toBeInTheDocument();
  });

  it("warns about an old price that the portfolio still uses", async () => {
    await open({ ...fund, price: priceOn(40, "1500", "stale") }, { history: history([40, "1500"]) });
    expect(panel("NAB").getByText("Kedaluwarsa")).toBeInTheDocument();
    expect(panel("NAB").getByText(/sudah terlalu lama/)).toBeInTheDocument();
  });

  it("keeps the rest of the page when only the history fails", async () => {
    const { user } = await open(fund, { history: history([1, "1618.67"], [2, "1617.5"]) });
    server.use(http.get("*/v1/instruments/:id/prices", ({ request }) => problem(request, 404, "RESOURCE_NOT_FOUND", "Tidak ada.")));
    await user.click(screen.getByRole("button", { name: "Semua" }));
    expect(await screen.findByText("Riwayat harga belum dapat dimuat")).toBeInTheDocument();
    expect(panel("NAB").getByText("Rp 1.618,67")).toBeInTheDocument();
  });

  it("places the points in time, oldest first", () => {
    const points = toPoints([makePrice(fund.id, "2026-12-22", "1618.67"), makePrice(fund.id, "2026-12-20", "1600")]);
    expect(points.map(({ time, price }) => [new Date(time).toISOString().slice(0, 10), price])).toEqual([["2026-12-20", 1600], ["2026-12-22", 1618.67]]);
  });
});

describe("prices around a split", () => {
  const old = makePrice(fund.id, "2026-12-20", "5000", { adjustedUnitPrice: "1000" });

  it("draws them in the same units", () => {
    expect(toPoints([makePrice(fund.id, "2026-12-22", "1010"), old]).map(({ price }) => price)).toEqual([1000, 1010]);
  });

  it("keeps the original in the table and says what it equals", async () => {
    const { user } = await open(fund, { history: [makePrice(fund.id, "2026-12-22", "1010"), old] });
    await user.click(await screen.findByRole("button", { name: "Tampilkan sebagai tabel" }));
    const [latest, earlier] = within(screen.getByRole("table", { name: "Riwayat harga" })).getAllByRole("row").slice(1);
    expect(earlier).toHaveTextContent(/Rp\s5\.000\s*setara Rp\s1\.000 sekarang/);
    expect(latest).not.toHaveTextContent("setara");
  });
});

describe("recording a price", () => {
  it("changes the value of the holding without a reload", async () => {
    const { user, state } = await open(fund, { history: history([1, "1618.67"]) });
    expect(await panel("Kepemilikanmu").findByText("Rp 212.500")).toBeInTheDocument();
    const form = await fillPrice(user, "2.000");
    await expectNoAxeViolations(screen.getByRole("dialog"));
    await user.click(form.getByRole("button", { name: "Simpan harga" }));

    expect(await panel("Kepemilikanmu").findByText("Rp 262.560,80")).toBeInTheDocument();
    expect(panel("NAB").getByText("Rp 2.000")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /^Catat NAB/ })).toHaveFocus();
    expect(state.recorded).toEqual([{ instrumentId: fund.id, date: day(0), unitPrice: "2000", source: "Situs bank kustodian", acceptWarnings: false }]);
  });

  it("needs a price and a source before anything is sent", async () => {
    const { user } = await open(fund);
    const form = await fillPrice(user, "0", "");
    await user.click(form.getByRole("button", { name: "Simpan harga" }));
    expect(await form.findByText("Isi harga lebih dari nol.")).toBeInTheDocument();
    expect(form.getByText(/^Tulis dari mana harga ini/)).toBeInTheDocument();
    expect(form.getByLabelText(/per unit$/)).toHaveFocus();
    expect(requests.sent).toEqual([]);
  });

  it("stores an unusual price only after it was confirmed", async () => {
    const message = "Harga ini 10 kali harga sebelumnya. Periksa titik dan komanya.";
    const { user, state } = await open(fund, { warnings: () => [{ path: ["body", "unitPrice"], code: "unusual_change", message }] });
    const form = await fillPrice(user, "16.186,7");
    await user.click(form.getByRole("button", { name: "Simpan harga" }));
    expect(await form.findByRole("alert")).toHaveTextContent(message);
    expect(state.recorded).toEqual([]);
    await expectNoAxeViolations(screen.getByRole("dialog"));

    await user.click(form.getByRole("button", { name: "Harga sudah benar, simpan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.recorded).toMatchObject([{ unitPrice: "16186.7", acceptWarnings: true }]);
    // Confirming is another change than asking.
    expect(new Set(requests.sent.map(({ key }) => key)).size).toBe(2);
  });

  it("asks again when the price was changed after the warning", async () => {
    const { user, state } = await open(fund, { warnings: ({ unitPrice }) => unitPrice === "1620" ? [] : [{ path: ["body", "unitPrice"], code: "unusual_change", message: "Jauh dari harga sebelumnya." }] });
    const form = await fillPrice(user, "16.200");
    await user.click(form.getByRole("button", { name: "Simpan harga" }));
    await form.findByText("Jauh dari harga sebelumnya.");
    await user.clear(form.getByLabelText(/per unit$/));
    await user.type(form.getByLabelText(/per unit$/), "1.620");
    expect(form.queryByRole("alert")).toBeNull();
    await user.click(form.getByRole("button", { name: "Simpan harga" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.recorded).toMatchObject([{ unitPrice: "1620", acceptWarnings: false }]);
  });

  it("keeps what was typed when saving fails", async () => {
    const { user } = await open(fund);
    const form = await fillPrice(user, "1.620");
    server.use(...scenarios.rateLimited());
    await user.click(form.getByRole("button", { name: "Simpan harga" }));
    expect(await form.findByText(/Coba lagi dalam/)).toBeInTheDocument();
    expect(form.getByLabelText(/per unit$/)).toHaveValue("1.620");
  });
});

describe("the facts", () => {
  it("shows what belongs to a fund, and nothing about bonds", async () => {
    await open(fund);
    expect(panel("Biaya").getByText("Gratis")).toBeInTheDocument();
    expect(panel("Biaya").getByText(/^1%, paling sedikit Rp\s5\.000$/)).toBeInTheDocument();
    expect(panel("Biaya").getByText("Pengelolaan per tahun")).toBeInTheDocument();
    expect(panel("Likuiditas").getByText("2 hari kerja")).toBeInTheDocument();
    expect(panel("Likuiditas").getByText("Batas jam 12 siang")).toBeInTheDocument();
    expect(panel("Sumber data").getByText(/Prospektus 2026/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Obligasi" })).toBeNull();
  });

  it("shows what belongs to a bond, nothing about funds, and what is unknown", async () => {
    const { container } = await open(bond);
    expect(panel("Obligasi").getByText("6,25%")).toBeInTheDocument();
    expect(panel("Obligasi").getByText("Setiap bulan")).toBeInTheDocument();
    expect(panel("Obligasi").getByText("Rp 1.000.000")).toBeInTheDocument();
    expect(panel("Obligasi").getByText("15 Mei 2030")).toBeInTheDocument();
    expect(panel("Obligasi").getByText("Belum diketahui")).toBeInTheDocument();
    expect(screen.queryByText("Pengelolaan per tahun")).toBeNull();
    expect(screen.getByRole("region", { name: "Harga" })).toBeInTheDocument();
    expect(panel("Kepemilikanmu").getByText("Kamu belum memiliki instrumen ini.")).toBeInTheDocument();
    expect(panel("Pembelian").getAllByText("Belum diketahui")).toHaveLength(2);
    await expectNoAxeViolations(container);
  });

  it("asks for a recommendation about an instrument that can be bought", async () => {
    const { unmount } = await open(fund);
    expect(panel("Pembelian").getByRole("link", { name: "Minta rekomendasi" })).toHaveAttribute("href", `/recommendations/new?instrument=${fund.id}`);
    unmount();
    await open({ ...bond, status: "matured" });
    expect(screen.queryByRole("link", { name: "Minta rekomendasi" })).toBeNull();
  });

  it("completes the data from here", async () => {
    const { user } = await open(fund);
    await user.click(screen.getByRole("button", { name: "Ubah data" }));
    expect(dialog().getByLabelText("Nama")).toHaveValue(fund.name);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: "Ubah data" })).toHaveFocus());
  });
});

it("explains an address without an instrument", async () => {
  server.use(...instrumentHandlers([]).handlers);
  renderPage(<InstrumentDetail id={fund.id} />);
  expect(await screen.findByRole("heading", { level: 1, name: "Instrumen tidak ditemukan" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Buka Jelajahi" })).toHaveAttribute("href", "/explore");
});

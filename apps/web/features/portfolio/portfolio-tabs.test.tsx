import type { PortfolioHolding, PortfolioSummary } from "@iuno/contracts";
import { PortfolioSummarySchema } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { fixture, moneyMarketFund, summary } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import Portfolio from "./portfolio";

const [held] = summary.holdings as [PortfolioHolding];
const bondFund = { ...moneyMarketFund, id: "00000000-0000-4000-8000-0000000000b1", externalId: "manual:bond", name: "Dana Obligasi Contoh", symbol: null, assetClass: "bond_fund" as const };
const stock = { ...moneyMarketFund, id: "00000000-0000-4000-8000-0000000000c1", externalId: "manual:stock", name: "Saham Contoh", symbol: "SCTH", assetClass: "equity" as const };
/** As text, 9 would come first: the order has to follow the amounts. */
const holdings: PortfolioHolding[] = [
  { ...held, currentValue: "212500.00", unrealizedPnl: "12500.00" },
  { ...held, instrument: bondFund, currentValue: "9000", unrealizedPnl: "-1000.5", priceQuality: "unavailable", priceSource: null },
  { ...held, instrument: stock, currentValue: "1000000", unrealizedPnl: "0" },
];

function serve(changes: Partial<PortfolioSummary>) {
  server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.json(fixture(PortfolioSummarySchema, { ...summary, ...changes }))));
}

async function renderPortfolio() {
  const user = userEvent.setup();
  const view = renderPage(<Portfolio />);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, ...view };
}

const table = () => screen.getByRole("table", { name: "Kepemilikan aktif" });
const shownNames = () => within(table()).getAllByRole("rowheader").map((header) => /Rincian (.+?), /.exec(within(header).getByRole("button").textContent)?.[1]);
const choose = async (user: ReturnType<typeof userEvent.setup>, list: string, option: string) => {
  await user.click(screen.getByRole("combobox", { name: list }));
  await user.click(await screen.findByRole("option", { name: option }));
};

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T03:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("the tabs", () => {
  it("start with the holdings and keep the choice in the address", async () => {
    const { user } = await renderPortfolio();
    expect(screen.getAllByRole("tab").map(({ textContent }) => textContent)).toEqual(["Kepemilikan", "Kinerja", "Transaksi", "Pendapatan & biaya"]);
    expect(screen.getByRole("tab", { name: "Kepemilikan" })).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByRole("tab", { name: "Transaksi" }));
    expect(window.location.search).toBe("?tab=transactions");
    expect(await screen.findByText(/Setoran awal/)).toBeVisible();
    expect(screen.queryByRole("table", { name: "Kepemilikan aktif" })).toBeNull();
  });

  it("open the transactions for a link to one goal", async () => {
    window.history.replaceState(null, "", "/portfolio?goal=00000000-0000-4000-8000-000000000001#transactions");
    await renderPortfolio();
    expect(screen.getByRole("tab", { name: "Transaksi" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Belum ada transaksi untuk tujuan ini")).toBeVisible();
  });

  it("scroll to the instrument that a link names", async () => {
    window.history.replaceState(null, "", `/portfolio#instrument-${moneyMarketFund.id}`);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    await renderPortfolio();
    expect(scrolled.mock.contexts).toEqual([screen.getByRole("row", { name: /Test Money Market Fund/ })]);
    scrolled.mockRestore();
  });

  it("ignores a tab that does not exist", async () => {
    window.history.replaceState(null, "", "/portfolio?tab=toString");
    await renderPortfolio();
    expect(table()).toBeVisible();
  });

  it("keeps the other tabs usable when the transactions fail", async () => {
    server.use(http.get("*/v1/portfolio/transactions", () => HttpResponse.error()));
    const { user } = await renderPortfolio();
    expect(table()).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Transaksi" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Transaksi belum dapat dimuat");
    expect(screen.queryByText("Ledger masih kosong")).toBeNull();

    server.use(...scenarios.success());
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByText(/Setoran awal/)).toBeVisible();
  });
});

describe("holdings", () => {
  it("are ordered by amount and by the chosen order", async () => {
    serve({ holdings });
    const { user, container } = await renderPortfolio();
    expect(shownNames()).toEqual(["Saham Contoh", "Test Money Market Fund", "Dana Obligasi Contoh"]);
    await expectNoAxeViolations(container);

    await choose(user, "Urutkan", "Nilai terkecil");
    expect(shownNames()).toEqual(["Dana Obligasi Contoh", "Test Money Market Fund", "Saham Contoh"]);
    await choose(user, "Urutkan", "Laba terbesar");
    expect(shownNames()).toEqual(["Test Money Market Fund", "Saham Contoh", "Dana Obligasi Contoh"]);
  });

  it("can be limited to one asset class", async () => {
    serve({ holdings });
    const { user, queryClient } = await renderPortfolio();
    await choose(user, "Kelas aset", "Reksa dana obligasi");
    expect(shownNames()).toEqual(["Dana Obligasi Contoh"]);
    expect(screen.getByText("1 dari 3 instrumen")).toBeVisible();

    // Its last unit is sold: the choice no longer exists.
    serve({ holdings: holdings.filter(({ instrument }) => instrument.id !== bondFund.id) });
    await queryClient.invalidateQueries();
    await waitFor(() => expect(shownNames()).toEqual(["Saham Contoh", "Test Money Market Fund"]));
    expect(screen.getByRole("combobox", { name: "Kelas aset" })).toHaveTextContent("Semua kelas aset");
  });

  it("offer no choices when there is nothing to choose", async () => {
    await renderPortfolio();
    expect(shownNames()).toHaveLength(1);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("explain an empty portfolio", async () => {
    server.use(...scenarios.empty());
    await renderPortfolio();
    expect(screen.getByRole("heading", { name: "Belum ada kepemilikan" })).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("heading", { name: /Alokasi/ })).toBeNull();
  });

  it("say which price was used", async () => {
    serve({ holdings });
    await renderPortfolio();
    const [, market, bond] = within(table()).getAllByRole("row").slice(1);
    expect(market).toHaveTextContent(/131,2804 unit× Rp\s1\.618,67, harga 20 Des 2026/);
    expect(bond).toHaveTextContent("harga transaksi 20 Des 2026");
  });
});

describe("the details of a holding", () => {
  const open = async (name: string) => {
    const view = await renderPortfolio();
    await view.user.click(screen.getByRole("button", { name: new RegExp(`^Rincian ${name}`) }));
    return { ...view, panel: screen.getByRole("dialog", { name }) };
  };
  const figure = (panel: HTMLElement, term: string) => within(panel).getByText(term, { selector: "dt, dt > button" }).closest("div");

  it("explain why a repaid bond counts at its principal", async () => {
    serve({ holdings: [{ ...held, latestUnitPrice: "1000000", priceAsOf: "2026-12-14T17:00:00.000Z", priceSource: "Kemenkeu", maturedOn: "2026-12-15" }] });
    const { panel } = await open(moneyMarketFund.name);
    expect(panel).toHaveTextContent("jatuh tempo pada 15 Des 2026");
    expect(panel).toHaveTextContent("catat pencairannya sebagai transaksi jual");
    expect(panel).toHaveTextContent(/Nilai pokok per 15 Des 2026.*Sumber: Kemenkeu/);
    expect(panel).not.toHaveTextContent("Terkini");
    await expectNoAxeViolations(panel);
  });

  it("show every figure and where the price comes from", async () => {
    serve({
      holdings: [{ ...held, latestUnitPrice: "1618.6712345", averageUnitCost: "1523.33333333" }],
      incomeAndCosts: { dividends: "3000", coupons: "0", fees: "700", taxes: "100", byInstrument: [{ instrument: moneyMarketFund, dividends: "3000", coupons: "0", fees: "500", taxes: "100" }] },
    });
    const { panel, user } = await open(moneyMarketFund.name);
    for (const [term, text] of [
      ["Nilai sekarang", /Rp\s212\.500/], ["Porsi portofolio", /41,46%/], ["Unit", /131,2804 unit/], ["Harga per unit", /Rp\s1\.618,6712345/],
      ["Modal", /Rp\s200\.000/], ["Biaya rata-rata per unit", /Rp\s1\.523,3333$/], ["Belum terealisasi", /\+Rp\s12\.500/], ["Terealisasi", /Rp\s0/],
      ["Dividen", /Rp\s3\.000/], ["Biaya", /Rp\s500/], ["Pajak", /Rp\s100/],
    ] as const) expect(figure(panel, term)).toHaveTextContent(text);
    expect(panel).toHaveTextContent("Harga pasar per 20 Des 2026, 10.00 WIB (3 hari yang lalu). Sumber: manual.");
    expect(within(panel).getByRole("link", { name: "Tanya Assistant tentang instrumen ini" })).toHaveAttribute("href", `/assistant?instrument=${moneyMarketFund.id}`);
    await expectNoAxeViolations(panel);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: new RegExp(`^Rincian ${moneyMarketFund.name}`) })).toHaveFocus();
  });

  it("say that there is no market price, and what is used instead", async () => {
    serve({ holdings });
    const { panel } = await open(bondFund.name);
    expect(within(panel).getByText("Belum ada harga pasar")).toBeVisible();
    expect(panel).toHaveTextContent("Memakai harga dari transaksi terakhir, 20 Des 2026, 10.00 WIB (3 hari yang lalu).");
    expect(panel).not.toHaveTextContent("Sumber:");
    expect(figure(panel, "Dividen")).toHaveTextContent(/Rp\s0/);
  });
});

describe("the allocation", () => {
  const item = (name: string) => within(screen.getByRole("region", { name: /^Alokasi/ })).getByText(name).closest("li");

  it("is compared with the target, in both directions", async () => {
    serve({ allocationDrift: { goalCount: 2, maxDriftPercent: "8.54", limitPercent: "5", isOverLimit: true, items: [
      { assetClass: "cash", percent: "58.54", targetPercent: "50", driftPercent: "8.54", driftAmount: "43750.5" },
      { assetClass: "bond_fund", percent: "0", targetPercent: "8.54", driftPercent: "-8.54", driftAmount: "-43750.5" },
      { assetClass: "money_market_fund", percent: "41.46", targetPercent: "41.46", driftPercent: "0", driftAmount: "0" },
    ] } });
    await renderPortfolio();
    expect(screen.getByRole("heading", { name: "Alokasi dibanding target" })).toBeVisible();
    expect(item("Kas")).toHaveTextContent(/58,54% dari target 50%8,54 poin persentase di atas target \(Rp\s43\.750,50\)/);
    expect(item("Reksa dana obligasi")).toHaveTextContent(/0% dari target 8,54%8,54 poin persentase di bawah target \(Rp\s43\.750,50\)/);
    expect(item("Reksa dana pasar uang")).toHaveTextContent("Sesuai target");
  });

  it("is shown without a comparison when there is no target", async () => {
    await renderPortfolio();
    expect(item("Kas")).toHaveTextContent(/58,54% Rp\s300\.000/);
    expect(screen.getByText(/muncul setelah ada tujuan aktif/)).toHaveTextContent("Selisih terhadap target muncul setelah ada tujuan aktif");
    expect(screen.getByRole("link", { name: "Buka Tujuan" })).toHaveAttribute("href", "/goals");
  });
});

describe("income and costs", () => {
  beforeEach(() => window.history.replaceState(null, "", "/portfolio?tab=income"));

  it("add up to the totals, including what has no instrument", async () => {
    serve({ incomeAndCosts: { dividends: "3000", coupons: "0", fees: "1500.5", taxes: "100", byInstrument: [{ instrument: moneyMarketFund, dividends: "3000", coupons: "0", fees: "500", taxes: "100" }] } });
    const { container } = await renderPortfolio();
    expect(screen.getByText("Total biaya").parentElement).toHaveTextContent(/Rp\s1\.500,50/);
    const rows = within(screen.getByRole("table", { name: "Pendapatan dan biaya per instrumen" })).getAllByRole("row").slice(1);
    const amounts = rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.querySelector("data")?.value));
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual(["Test Money Market FundReksa dana pasar uang", "Tanpa instrumen"]);
    expect(amounts).toEqual([["3000", "0", "500", "100"], ["0", "0", "1000.5", "0"]]);
    await expectNoAxeViolations(container);
  });

  it("leaves out the extra row when everything has an instrument", async () => {
    serve({ incomeAndCosts: { dividends: "3000", coupons: "0", fees: "0.00", taxes: "0", byInstrument: [{ instrument: moneyMarketFund, dividends: "3000.00", coupons: "0", fees: "0", taxes: "0" }] } });
    await renderPortfolio();
    expect(screen.queryByText("Tanpa instrumen")).toBeNull();
  });

  it("explains that there is nothing yet", async () => {
    await renderPortfolio();
    expect(screen.getByRole("heading", { name: "Belum ada pendapatan atau biaya" })).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

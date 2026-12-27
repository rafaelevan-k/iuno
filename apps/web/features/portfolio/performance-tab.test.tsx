import { PortfolioPerformanceSchema, PortfolioSummarySchema, type PortfolioPerformance, type PortfolioSummary } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartLine } from "@/components/charts/chart-lines";
import { expectNoAxeViolations } from "@/test/axe";
import { emptyPerformance, fixture, moneyMarketFund, performance, summary } from "@/test/fixtures";
import { problem } from "@/test/problems";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { linesFor, toPerformancePoints, type PerformancePoint } from "./performance-points";
import Portfolio from "./portfolio";

// The drawing has a test of its own; here it matters what is drawn.
vi.mock("@/components/charts/time-chart", () => ({
  default: ({ label, points, lines }: { label: string; points: PerformancePoint[]; lines: ChartLine<keyof PerformancePoint>[] }) => (
    <div role="img" aria-label={label}>{lines.map(({ key, dash }) => `${key}${dash ? " (putus-putus)" : ""}: ${points.map((point) => String(point[key])).join(" ")}`).join("; ")}</div>
  ),
}));

let requested: string[];

/** `summaries` holds the portfolio at earlier moments. */
function serve(changes: Partial<PortfolioPerformance>, now: Partial<PortfolioSummary> = {}, summaries: Record<string, Partial<PortfolioSummary>> = {}) {
  server.use(
    http.get("*/v1/portfolio/performance", ({ request }) => {
      const period = new URL(request.url).searchParams.get("period");
      requested.push(String(period));
      return HttpResponse.json(fixture(PortfolioPerformanceSchema, { ...performance, ...changes, period: period as PortfolioPerformance["period"] }));
    }),
    http.get("*/v1/portfolio/summary", ({ request }) => {
      const asOf = new URL(request.url).searchParams.get("asOf");
      return HttpResponse.json(fixture(PortfolioSummarySchema, { ...summary, ...now, ...(asOf ? summaries[asOf] : {}) }));
    }),
  );
}

async function open(search = "") {
  window.history.replaceState(null, "", `/portfolio?tab=performance${search}`);
  const user = userEvent.setup();
  const view = renderPage(<Portfolio />);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, ...view };
}

const chart = () => screen.findByRole("img", { name: /^Nilai portofolio dibanding setoran bersih/ });
/** The name of a figure can be a button that explains it. */
const NAME = { selector: "dt, dt > button" };
const figure = (term: string) => screen.getByText(term, NAME).closest("div")?.textContent?.replace(/\s/g, " ");
const legend = () => within(screen.getByRole("list", { name: "Keterangan garis" })).getAllByRole("listitem").map(({ textContent }) => textContent);

beforeEach(() => { requested = []; });

describe("the performance tab", () => {
  it("draws the value next to the deposits and explains every figure", async () => {
    serve({ dailyVolatilityPercent: "0.8", maxDrawdown: { percent: "-12.3456", peakDate: "2026-12-18", troughDate: "2026-12-19" } });
    const { container } = await open();
    expect(await chart()).toHaveTextContent("netDeposits (putus-putus): 500000 500000 500000; value: 500000 506250.5 512500");
    expect(await chart()).toHaveAccessibleName(/18 Des 2026 sampai 20 Des 2026, terakhir Rp\s512\.500$/);
    expect(legend()).toEqual(["Setoran bersih", "Nilai portofolio"]);
    expect(figure("Return")).toBe("Return+2,5%Hasil investasi tanpa terpengaruh setoran dan penarikan.");
    expect(figure("Untung/rugi")).toContain("+Rp 12.500");
    expect(figure("Penurunan terdalam")).toBe("Penurunan terdalam-12,35%Turun paling dalam dari puncak ke titik terendah sesudahnya: 18 Des 2026 sampai 19 Des 2026.");
    expect(figure("Volatilitas harian")).toContain("0,8%Seberapa jauh");
    expect(screen.queryByRole("note")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("asks for another period and keeps it in the address", async () => {
    serve({});
    const { user } = await open();
    expect(requested).toEqual(["all"]);
    await user.click(screen.getByRole("button", { name: "3 bulan" }));
    expect(window.location.search).toBe("?tab=performance&period=3m");
    await waitFor(() => expect(requested).toEqual(["all", "3m"]));
    expect(screen.getByRole("button", { name: "3 bulan" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Semua" })).toHaveAttribute("aria-pressed", "false");
  });

  it("starts with the period of the address, unless there is no such period", async () => {
    serve({});
    const { unmount } = await open("&period=1y");
    expect(requested).toEqual(["1y"]);
    unmount();
    await open("&period=2w");
    expect(requested).toEqual(["1y", "all"]);
  });

  it("only speaks of a year when the period can be one", async () => {
    serve({});
    const { user } = await open();
    expect(figure("Return per tahun (CAGR)")).toMatch(/^Return per tahun \(CAGR\)—Tidak tersediaMuncul setelah uangmu bekerja satu tahun/);
    expect(figure("Volatilitas per tahun")).toContain("Muncul setelah");
    await user.click(screen.getByRole("button", { name: "1 bulan" }));
    expect(screen.queryByText("Return per tahun (CAGR)")).toBeNull();

    serve({ annualizedReturnPercent: "10.02", annualizedVolatilityPercent: "14" });
    await user.click(screen.getByRole("button", { name: "1 tahun" }));
    await waitFor(() => expect(figure("Return per tahun (CAGR)")).toContain("+10,02%Return seolah"));
    expect(figure("Volatilitas per tahun")).toContain("14%Volatilitas harian yang");
  });

  it("gives the same figures as a table, the latest first", async () => {
    serve({});
    const { user, container } = await open();
    await user.click(screen.getByRole("button", { name: "Tampilkan sebagai tabel" }));
    const rows = within(screen.getByRole("table", { name: "Nilai portofolio dan setoran bersih" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent?.replace(/\s/g, " "))).toEqual([
      "20 Des 2026Rp 512.500Rp 500.000", "19 Des 2026Rp 506.250,50Rp 500.000", "18 Des 2026Rp 500.000Rp 500.000",
    ]);
    expect(screen.queryByRole("img", { name: /^Nilai portofolio/ })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("writes one day out instead of drawing it", async () => {
    serve({ from: "2026-12-20", points: performance.points.slice(-1) });
    await open();
    expect(screen.getByText(/^Baru ada satu hari/)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Nilai portofolio dan setoran bersih" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /^Nilai portofolio/ })).toBeNull();
    // There is no earlier day to compare the allocation with.
    expect(screen.queryByRole("heading", { name: "Pergeseran alokasi" })).toBeNull();
  });

  it("says that there is nothing yet, without a single zero", async () => {
    serve(emptyPerformance);
    const { container } = await open();
    expect(screen.getByText("Belum ada kinerja untuk dihitung")).toBeInTheDocument();
    expect(screen.queryByRole("definition", { name: "Return" })).toBeNull();
    expect(screen.queryByText("Return", NAME)).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("shows losses and more withdrawn than deposited", async () => {
    serve({
      netDeposits: "-250000", gain: "-1500.5", returnPercent: "-3.2",
      points: performance.points.map((point) => ({ ...point, netDeposits: "-250000" })),
    });
    await open();
    expect(await chart()).toHaveTextContent("netDeposits (putus-putus): -250000 -250000 -250000");
    expect(figure("Return")).toContain("-3,2%");
    expect(figure("Untung/rugi")).toContain("-Rp 1.500,50");
    expect(figure("Setoran bersih")).toContain("-Rp 250.000");
    expect(screen.queryByText(/berlawanan arah/)).toBeNull();
  });

  it("explains a loss in percent next to a gain in money", async () => {
    serve({ returnPercent: "-7.98", gain: "282520" });
    await open();
    expect(screen.getByText(/berlawanan arah/)).toBeInTheDocument();
  });

  it("marks what was calculated without current prices", async () => {
    const [first, second, third] = performance.points as [PortfolioPerformance["points"][number], PortfolioPerformance["points"][number], PortfolioPerformance["points"][number]];
    const incomplete = ["A", "B", "C", "D"].map((name, index) => ({ instrumentId: moneyMarketFund.id.replace(/1$/, String(index + 1)), name: `Dana ${name}`, days: 4 - index }));
    serve({
      points: [first, { ...second, priceCoverage: "partial" }, { ...third, priceCoverage: "none" }],
      priceCoverage: { status: "partial", completeDays: 1, totalDays: 3, incomplete },
    });
    const { user, container } = await open();
    expect(await chart()).toHaveTextContent("estimate (putus-putus): 500000 506250.5 512500; value: 500000 null null");
    expect(legend()).toEqual(["Setoran bersih", "Perkiraan, harga tidak lengkap", "Nilai portofolio"]);
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Harga lengkap hanya ada di 1 dari 3 hari.");
    expect(note).toHaveTextContent("Dana A (4 hari), Dana B (3 hari), Dana C (2 hari), dan 1 lainnya.");
    expect(within(note).getByRole("link", { name: "Dana A" })).toHaveAttribute("href", `/explore/${moneyMarketFund.id}`);
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Tampilkan sebagai tabel" }));
    const rows = within(screen.getByRole("table", { name: "Nilai portofolio dan setoran bersih" })).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent?.includes("Perkiraan"))).toEqual([true, true, false]);
  });

  it("explains why it can be more than the value above", async () => {
    serve({ assumedDeposits: "100000" });
    await open();
    expect(screen.getByRole("note")).toHaveTextContent(/lebih tinggi Rp\s100\.000 dari nilai portofolio di atas/);
  });

  it("names a long history's points by the week", async () => {
    serve({ interval: "week" });
    await open();
    expect(screen.getByText(/satu titik per minggu$/)).toBeInTheDocument();
  });

  it("keeps the rest of the page when it fails, and tries again", async () => {
    server.use(http.get("*/v1/portfolio/performance", ({ request }) => problem(request, 404, "RESOURCE_NOT_FOUND", "Tidak ada.")));
    const { user } = await open();
    expect(screen.getByText("Kinerja belum dapat dimuat")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Nilai portofolio" })).toBeInTheDocument();
    serve({});
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await chart()).toBeInTheDocument();
  });
});

describe("the shift in allocation", () => {
  const start = "2026-12-18T16:59:59.999Z";
  const rows = () => within(screen.getByRole("table", { name: "Pergeseran alokasi" })).getAllByRole("row").slice(1)
    .map((row) => [within(row).getByRole("rowheader"), ...within(row).getAllByRole("cell")].map((cell) => cell.lastChild?.textContent));

  it("compares the start of the period with now and the target", async () => {
    serve({}, {
      allocationDrift: {
        goalCount: 1,
        maxDriftPercent: "38.54",
        limitPercent: "5",
        isOverLimit: true,
        items: [
          { assetClass: "cash", percent: "58.54", targetPercent: "20", driftPercent: "38.54", driftAmount: "197500" },
          { assetClass: "money_market_fund", percent: "41.46", targetPercent: "80", driftPercent: "-38.54", driftAmount: "-197500" },
        ],
      },
    }, { [start]: { allocation: [{ assetClass: "cash", value: "450000", percent: "90" }, { assetClass: "equity", value: "50000", percent: "10" }], allocationDrift: null } });
    const { container } = await open();
    expect(rows()).toEqual([
      ["Kas", "90%", "58,54%", "Turun 31,46 poin persentase", "20%"],
      ["Reksa dana pasar uang", "0%", "41,46%", "Naik 41,46 poin persentase", "80%"],
      ["Saham", "10%", "0%", "Turun 10 poin persentase", "—Tidak tersedia"],
    ]);
    await expectNoAxeViolations(container);
  });

  it("does without a target or an earlier value", async () => {
    serve({}, {}, { [start]: { allocation: [] } });
    await open();
    expect(rows()).toEqual([["Kas", "—Tidak tersedia", "58,54%", "—Tidak tersedia"], ["Reksa dana pasar uang", "—Tidak tersedia", "41,46%", "—Tidak tersedia"]]);
    expect(screen.getByText(/Target muncul setelah ada tujuan aktif/)).toBeInTheDocument();
  });
});

describe("the lines", () => {
  const at = (...coverage: PortfolioPerformance["points"][number]["priceCoverage"][]) =>
    toPerformancePoints(coverage.map((priceCoverage, index) => ({ date: `2026-12-0${index + 1}`, value: String(index + 1), netDeposits: "0", priceCoverage })));

  it("reach the days next to an incomplete one with the estimate only", () => {
    const points = at("complete", "complete", "partial", "complete", "complete");
    expect(points.map(({ value }) => value)).toEqual([1, 2, null, 4, 5]);
    expect(points.map(({ estimate }) => estimate)).toEqual([null, 2, 3, 4, null]);
  });

  it("are left out when they have nothing to show", () => {
    expect(linesFor(at("complete", "complete")).map(({ key }) => key)).toEqual(["netDeposits", "value"]);
    expect(linesFor(at("none", "partial")).map(({ key }) => key)).toEqual(["netDeposits", "estimate"]);
  });
});

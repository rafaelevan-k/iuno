import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { moneyMarketFund, summary } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { renderPage } from "@/test/render";
import { dialog, renderPortfolio } from "@/test/render-portfolio";
import { server } from "@/test/server";
import Portfolio from "./portfolio";

beforeEach(() => window.history.replaceState(null, "", "/portfolio?tab=transactions"));
afterEach(() => { act(() => { toast.dismiss(); }); });

describe("loading the page", () => {
  it("says so when only the catalog is missing, instead of calling it empty", async () => {
    server.use(http.get("*/v1/instruments", () => HttpResponse.error()));
    await renderPortfolio();
    expect(await screen.findByRole("alert")).toHaveTextContent("Data terbaru belum dapat dimuat");
  });

  it("does not call the ledger empty before it knows", async () => {
    server.use(http.get("*/v1/portfolio/summary", () => new Promise<HttpResponse<null>>(() => {})));
    renderPage(<Portfolio />);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat data…");
    expect(screen.queryByText(/masih kosong|Belum ada kepemilikan/)).toBeNull();
  });

  it("shows amounts, units, and times in one format", async () => {
    await renderPortfolio();
    expect(within(screen.getByText("Setoran awal").closest("tr")!).getByText("20 Des 2026, 10.00 WIB")).toBeInTheDocument();
    expect(screen.getAllByText(/^\+Rp\s12\.500$/)[0]).toHaveClass("text-positive!");
    expect(screen.getByRole("link", { name: "Simulasi skenario" })).toHaveAttribute("href", "/portfolio/scenarios");
  });

  it("explains an empty ledger", async () => {
    server.use(...scenarios.empty());
    await renderPortfolio();
    expect(screen.getByRole("heading", { name: "Ledger masih kosong" })).toBeInTheDocument();
  });

  it("shows no amounts when the API fails, and recovers on retry", async () => {
    server.use(...scenarios.unavailable());
    const { user } = await renderPortfolio();
    expect(screen.getByRole("alert")).toHaveTextContent("Data portofolio belum dapat dimuat");
    expect(document.body).not.toHaveTextContent(/Rp|masih kosong|Belum ada kepemilikan/);

    server.use(...scenarios.success());
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));

    expect(await screen.findByText(/Setoran awal/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("links from other pages", () => {
  it.each(["transaction", "contribution"])("open the dialog with ?add=%s, once", async (add) => {
    window.history.replaceState(null, "", `/portfolio?tab=transactions&add=${add}#top`);
    const { user } = await renderPortfolio();
    expect(dialog().getByRole("heading", { name: /Catat transaksi/ })).toBeInTheDocument();

    await user.click(dialog().getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/portfolio?tab=transactions#top");
  });

  it("open the dialog again when the page is already there, and clean up after saving", async () => {
    const { user } = await renderPortfolio();
    expect(screen.queryByRole("dialog")).toBeNull();

    act(() => window.history.pushState(null, "", "/portfolio?tab=transactions&add=transaction"));
    await screen.findByRole("dialog");
    await user.type(dialog().getByLabelText("Nominal setoran"), "1000");
    await user.click(dialog().getByRole("button", { name: "Simpan transaksi" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.search).toBe("?tab=transactions");
  });

  it("ignore other values", async () => {
    window.history.replaceState(null, "", "/portfolio?add=everything");
    await renderPortfolio();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("show the instrument they name", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    window.history.replaceState(null, "", `/portfolio#instrument-${moneyMarketFund.id}`);
    await renderPortfolio();
    expect((scrolled.mock.contexts[0] as Element).textContent).toContain(moneyMarketFund.name);
    scrolled.mockRestore();
  });
});

describe("a ledger that is not complete", () => {
  it("warns next to the totals and opens the form for the missing deposit", async () => {
    server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.json({ ...summary, cashIncomplete: { missingAmount: "100000.5", since: "2026-08-02" } })));
    const { user } = await renderPortfolio();
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(/Mulai 2 Agu 2026.*minimal Rp\s100\.000,50/);
    await expectNoAxeViolations(note);
    await user.click(within(note).getByRole("button", { name: "Catat setoran" }));
    expect(dialog().getByRole("combobox", { name: "Jenis transaksi" })).toHaveTextContent("Setoran kas");
  });
});

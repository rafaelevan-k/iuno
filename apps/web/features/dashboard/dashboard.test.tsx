import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { portfolioKeys } from "@/lib/queries/portfolio";
import { expectNoAxeViolations } from "@/test/axe";
import { summary } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import Dashboard from "./dashboard";

/** Every amount on the page that is not inside a section labelled "Contoh". */
function unlabelledAmounts() {
  return [...document.querySelectorAll("data")].filter((amount) => {
    const section = amount.closest("article, section");
    return !section?.querySelector("mark") && !section?.parentElement?.querySelector(":scope > div mark");
  });
}

describe("Dashboard", () => {
  it("shows the ledger", async () => {
    const { container } = renderPage(<Dashboard />);
    expect(await screen.findByText("Ledger tersambung")).toBeInTheDocument();
    expect(screen.getByText(/^Rp\s512\.500$/)).toBeInTheDocument();
    expect(screen.getByText(/^Rp\s300\.000$/)).toBeInTheDocument();
    expect(screen.getByText("Test Money Market Fund")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it.each(["offline", "unavailable", "unauthenticated", "rateLimited"] as const)("shows no example value, cash, or holdings: %s", async (name) => {
    server.use(...scenarios[name]());
    renderPage(<Dashboard />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Nilai portofolio belum dapat dimuat");
    expect(screen.getByText("Ledger tidak tersambung")).toBeInTheDocument();
    for (const label of ["Nilai portofolio", "Modal tercatat", "Kas", "Kepemilikan", "Orbit alokasi"]) expect(screen.queryByText(label)).toBeNull();
    expect(unlabelledAmounts()).toEqual([]);
  });

  it("shows no amount while loading", () => {
    server.use(http.get("*/v1/portfolio/summary", () => new Promise<HttpResponse<null>>(() => {})));
    renderPage(<Dashboard />);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat data…");
    expect(unlabelledAmounts()).toEqual([]);
  });

  it("recovers on retry", async () => {
    server.use(...scenarios.offline());
    renderPage(<Dashboard />);
    const alert = await screen.findByRole("alert");
    server.use(...scenarios.success());
    await userEvent.click(within(alert).getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByText("Ledger tersambung")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the last known figures when an update fails, and says so", async () => {
    const { queryClient } = renderPage(<Dashboard />);
    await screen.findByText("Ledger tersambung");
    server.use(...scenarios.offline());
    void queryClient.invalidateQueries({ queryKey: portfolioKeys.all });
    expect(await screen.findByRole("alert")).toHaveTextContent("Data terbaru belum dapat dimuat");
    expect(screen.getByText("Belum diperbarui")).toBeInTheDocument();
    expect(screen.getByText(/^Rp\s512\.500$/)).toBeInTheDocument();
  });

  it("names the largest difference from the target, without a limit it does not have", async () => {
    const drift = (driftPercent: string) => ({ goalCount: 1, maxDriftPercent: "12.5", items: [{ assetClass: "bond_fund", percent: "10", targetPercent: "22.5", driftPercent, driftAmount: "0" }] });
    server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.json({ ...summary, allocationDrift: drift("-12.5") })));
    const { queryClient } = renderPage(<Dashboard />);
    expect(await screen.findByText("Reksa dana obligasi: 12,5 poin persentase di bawah target")).toBeInTheDocument();
    server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.json({ ...summary, allocationDrift: drift("12.5") })));
    await queryClient.invalidateQueries({ queryKey: portfolioKeys.all });
    expect(await screen.findByText("Reksa dana obligasi: 12,5 poin persentase di atas target")).toBeInTheDocument();
  });

  it("does not judge the allocation without a target", async () => {
    renderPage(<Dashboard />);
    expect(await screen.findByText("Belum ada target pembanding")).toBeInTheDocument();
    expect(screen.queryByText(/masih dalam batas/)).toBeNull();
  });

  it("warns that a deposit is missing, without the amount while amounts are hidden", async () => {
    server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.json({ ...summary, cashIncomplete: { missingAmount: "77000", since: "2026-08-02" } })));
    renderPage(<Dashboard />);
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent(/minimal Rp\s77\.000/);
    expect(within(note).getByRole("link", { name: "Catat setoran" })).toHaveAttribute("href", "/portfolio?add=transaction");
    await userEvent.click(screen.getByRole("button", { name: "Sembunyikan nilai portofolio" }));
    expect(note).toHaveTextContent("Catat setoran yang kurang");
    expect(note).not.toHaveTextContent("77.000");
  });

  it("does not invent holdings for an empty ledger", async () => {
    server.use(...scenarios.empty());
    renderPage(<Dashboard />);
    expect(await screen.findByRole("heading", { name: "Belum ada kepemilikan" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Alokasi muncul setelah transaksi pertama/)).toBeInTheDocument());
  });
});

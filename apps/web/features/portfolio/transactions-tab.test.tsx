import { act, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toast } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit, moneyMarketFund, subscription, summary } from "@/test/fixtures";
import { makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { problem } from "@/test/problems";
import { choose, dialog, openDetails, openNewTransaction, renderPortfolio } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";

const requests = recordRequests();
const goal = makeGoal({ name: "Dana pendidikan" });
const voided = { ...deposit, id: "00000000-0000-4000-8000-000000000021", notes: "Salah ketik", occurredAt: "2026-11-02T03:00:00.000Z", voidedAt: "2026-11-03T03:00:00.000Z" };
const linked = { ...deposit, id: "00000000-0000-4000-8000-000000000022", notes: "Untuk sekolah", goalId: goal.id, occurredAt: "2026-10-31T18:00:00.000Z" };

const open = (query: string) => window.history.replaceState(null, "", `/portfolio?${query}`);
const table = () => within(screen.getByRole("table", { name: "Riwayat transaksi" }));
const count = () => table().getAllByRole("row").length - 1;
const heading = () => screen.getByRole("heading", { name: "Riwayat transaksi" });

beforeEach(() => {
  open("tab=transactions");
  server.use(...onboardingHandlers({ goals: [goal] }).handlers, ...ledgerHandlers({ summary, transactions: [subscription, deposit, voided, linked], instruments: [moneyMarketFund] }));
});
afterEach(() => { act(() => { toast.dismiss(); }); });

describe("filters", () => {
  it("are kept in the address and sent to the API", async () => {
    const { user, container } = await renderPortfolio();
    expect(count()).toBe(3);
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await choose(user, "Jenis", "Setoran kas");
    await waitFor(() => expect(count()).toBe(2));
    await user.type(screen.getByLabelText("Sampai tanggal"), "2026-11-01");
    await waitFor(() => expect(count()).toBe(1));
    expect(window.location.search).toBe("?tab=transactions&type=cash_deposit&to=2026-11-01");
    expect(requests.loaded.at(-1)).toContain("type=cash_deposit&to=2026-11-01&status=active");
    expect(screen.getByText("1 transaksi cocok")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Filter (2)" })).toHaveAttribute("aria-expanded", "true");
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Hapus filter" }));
    await waitFor(() => expect(count()).toBe(3));
    expect(window.location.search).toBe("?tab=transactions");
  });

  it("come from the address, and leave out what cannot be read", async () => {
    open(`tab=transactions&status=voided&q=salah&type=gift&instrument=x&from=2026-13-40`);
    await renderPortfolio();
    expect(count()).toBe(1);
    expect(table().getByText("Dibatalkan")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("salah");
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveTextContent("Yang dibatalkan");
    expect(requests.loaded.filter((path) => path.includes("/transactions?"))).toEqual(["/api/v1/portfolio/transactions?status=voided&search=salah&limit=25"]);
  });

  it("search the notes once typing stops", async () => {
    const { user } = await renderPortfolio();
    requests.loaded = [];
    await user.type(screen.getByRole("searchbox", { name: "Cari di catatan transaksi" }), "sekolah");
    await waitFor(() => expect(screen.getByText("1 transaksi cocok")).toBeInTheDocument());
    expect(requests.loaded).toHaveLength(1);
    expect(window.location.search).toBe("?tab=transactions&q=sekolah");
  });

  it("say that nothing matches instead of calling the ledger empty", async () => {
    open("tab=transactions&q=tidak+ada");
    const { user } = await renderPortfolio();
    expect(screen.getByText("Tidak ada transaksi yang cocok")).toBeInTheDocument();
    expect(screen.queryByText("Ledger masih kosong")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tampilkan semua transaksi" }));
    await waitFor(() => expect(count()).toBe(3));
    expect(heading()).toHaveFocus();
  });
});

describe("the history of one goal", () => {
  it("opens from a link of the goals page, and new entries are for that goal", async () => {
    open(`goal=${goal.id}#transactions`);
    const { user } = await renderPortfolio();
    expect(count()).toBe(1);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Tujuan" })).toHaveTextContent("Dana pendidikan"));
    await openNewTransaction(user);
    expect(dialog().getByRole("combobox", { name: /^Untuk tujuan/ })).toHaveTextContent("Dana pendidikan");
  });

  it("explains how to link one when there is none", async () => {
    server.use(...ledgerHandlers({ summary, transactions: [deposit], instruments: [] }));
    open(`goal=${goal.id}#transactions`);
    await renderPortfolio();
    expect(screen.getByText("Belum ada transaksi untuk tujuan ini")).toBeInTheDocument();
  });
});

describe("a long history", () => {
  const many = Array.from({ length: 60 }, (_, index) => ({ ...deposit, id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`, notes: `Setoran ke-${index + 1}` }));
  beforeEach(() => server.use(...ledgerHandlers({ summary, transactions: many, instruments: [] })));

  it("loads page by page until the end, and goes on where the reading was", async () => {
    const { user } = await renderPortfolio();
    expect(count()).toBe(25);
    expect(screen.getByText("25 transaksi terbaru dimuat")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(count()).toBe(50));
    await waitFor(() => expect(document.activeElement?.closest("tr")).toHaveTextContent("Setoran ke-26"));
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(count()).toBe(60));
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
    expect(screen.getByText("60 transaksi")).toBeInTheDocument();
  });

  it("keeps what is there when the next page fails", async () => {
    const { user } = await renderPortfolio();
    server.use(http.get("*/v1/portfolio/transactions", ({ request }) => problem(request, 400, "INVALID_CURSOR", "The cursor is not valid.")));
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Transaksi berikutnya belum dapat dimuat");
    expect(count()).toBe(25);
    server.use(...ledgerHandlers({ summary, transactions: many, instruments: [] }));
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(count()).toBeGreaterThanOrEqual(25);
  });
});

describe("the panel of one transaction", () => {
  it("shows every figure and what happened to it", async () => {
    server.use(...ledgerHandlers({ summary, transactions: [{ ...subscription, notes: "Rutin", feeAmount: "1500.00", goalId: goal.id, version: 2, updatedAt: "2026-12-21T03:00:00.000Z" }], instruments: [moneyMarketFund] }));
    const { user } = await renderPortfolio();
    const panel = await openDetails(user, "Rutin");
    expect(panel.getByRole("heading", { name: "Test Money Market Fund" })).toBeInTheDocument();
    for (const [term, value] of [["NAB per unit", /Rp\s1\.523,4567/], ["Unit", /131,2804/], ["Biaya", /Rp\s1\.500/], ["Pengaruh ke kas", /-Rp\s200\.000/], ["Untuk tujuan", /Dana pendidikan/]] as const) {
      await waitFor(() => expect(panel.getByText(term).closest("div")).toHaveTextContent(value));
    }
    expect(panel.queryByText("Pajak")).toBeNull();
    const history = await panel.findByRole("list");
    expect(within(history).getAllByRole("listitem").map((item) => item.textContent)).toEqual([expect.stringContaining("Dicatat oleh kamu"), expect.stringContaining("Dikoreksi oleh kamu")]);
    expect(requests.sent).toEqual([]);
    await expectNoAxeViolations(screen.getByRole("dialog"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: /Test Money Market Fund/ })).toHaveFocus());
  });

  it("offers no changes for a cancelled transaction", async () => {
    open("tab=transactions&status=all");
    const { user } = await renderPortfolio();
    const panel = await openDetails(user, "Salah ketik");
    expect(await panel.findByText("Dibatalkan oleh kamu")).toBeInTheDocument();
    expect(panel.getByText("Tidak lagi dihitung")).toBeInTheDocument();
    expect(panel.queryByRole("button", { name: /Koreksi|Batalkan/ })).toBeNull();
  });
});

describe("cancelling", () => {
  const askToCancel = async (user: Awaited<ReturnType<typeof renderPortfolio>>["user"]) => {
    await user.click((await openDetails(user, "Setoran awal")).getByRole("button", { name: "Batalkan transaksi" }));
    return dialog().findByRole("button", { name: "Ya, batalkan" });
  };

  it("needs a confirmation and names the version", async () => {
    const { user } = await renderPortfolio();
    await askToCancel(user);
    await user.click(dialog().getByRole("button", { name: "Kembali" }));
    expect(requests.sent).toEqual([]);
    await waitFor(() => expect(document.activeElement?.closest("tr")).toHaveTextContent("Setoran awal"));

    await user.click(await askToCancel(user));
    expect(await screen.findByText("Transaksi dibatalkan")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Setoran awal")).toBeNull());
    expect(requests.changes).toMatchObject([{ operation: "delete", entityId: deposit.id, base: { version: deposit.version } }]);
  });

  it("closes and reloads when the entry was changed somewhere else", async () => {
    const { user } = await renderPortfolio();
    const confirm = await askToCancel(user);
    server.use(...scenarios.outdated());
    requests.loaded = [];
    await user.click(confirm);
    expect(await screen.findByText("Perlu kamu pilih")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(requests.loaded.some((path) => path.startsWith("/api/v1/portfolio/transactions?"))).toBe(true));
  });

  it("repeats the same change when it is confirmed again", async () => {
    const { user } = await renderPortfolio();
    await askToCancel(user);
    server.use(...scenarios.offline());
    for (const times of [1, 2]) {
      await user.click(await dialog().findByRole("button", { name: "Ya, batalkan" }));
      await waitFor(() => expect(requests.sent).toHaveLength(times));
      await dialog().findByRole("button", { name: "Ya, batalkan" });
    }
    expect(requests.changes[1]).toEqual(requests.changes[0]);
  });
});

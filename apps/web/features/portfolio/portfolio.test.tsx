import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit, moneyMarketFund, subscription, summary } from "@/test/fixtures";
import { makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import Portfolio from "./portfolio";

type Sent = { method: string; path: string; key: string | null; ifMatch: string | null; body: unknown };

/** Every change the page sent, in order. */
let sent: Sent[];
/** Every path the page loaded, in order. */
let loaded: string[];

beforeEach(() => {
  window.history.replaceState(null, "", "/portfolio?tab=transactions");
  sent = [];
  loaded = [];
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    if (request.method === "GET") {
      loaded.push(new URL(request.url).pathname);
      return;
    }
    const entry: Sent = { method: request.method, path: new URL(request.url).pathname, key: request.headers.get("Idempotency-Key"), ifMatch: request.headers.get("If-Match"), body: null };
    sent.push(entry);
    const text = await request.clone().text();
    entry.body = text ? JSON.parse(text) : null;
  });
});

afterEach(() => { act(() => { toast.dismiss(); }); });

async function renderPortfolio() {
  const user = userEvent.setup();
  const view = renderPage(<><Portfolio /><Toaster /></>);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, ...view };
}

const dialog = () => within(screen.getByRole("dialog"));

async function openNewTransaction(user: UserEvent) {
  await user.click(screen.getByRole("button", { name: "Catat transaksi" }));
  return dialog();
}

/** The list row for a transaction, found by its note. */
const row = (note: string) => within(screen.getByText(new RegExp(note)).closest("article")!);

describe("transaction dialog", () => {
  it("records a deposit and shows it in the list", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);

    await user.type(form.getByLabelText(/Nominal bruto/), "250000,50");
    await user.type(form.getByLabelText(/Catatan/), "Gaji Desember");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));

    expect(await screen.findByText("Perubahan tersimpan")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText(/Gaji Desember/)).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", ifMatch: null, body: { type: "cash_deposit", currency: "IDR", grossAmount: "250000.50", feeAmount: "0", taxAmount: "0", notes: "Gaji Desember" } });
  });

  it("sends the instrument, units, and full NAV for a fund subscription", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);

    await user.selectOptions(form.getByLabelText("Jenis transaksi"), "subscription");
    await user.selectOptions(form.getByLabelText(/^Instrumen/), moneyMarketFund.id);
    await user.type(form.getByLabelText("Jumlah unit"), "131,2804");
    await user.type(form.getByLabelText(/Harga per unit/), "1523,4567");
    await user.type(form.getByLabelText(/Nominal bruto/), "200000");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));

    expect(await screen.findByText("Perubahan tersimpan")).toBeInTheDocument();
    expect(sent[0]?.body).toMatchObject({ type: "subscription", instrumentId: moneyMarketFund.id, quantity: "131.2804", unitPrice: "1523.4567", grossAmount: "200000" });
  });

  it.each([
    ["an empty amount", ""],
    ["text", "abc"],
    ["more than two decimals", "1000.555"],
    ["a negative amount", "-5"],
  ])("does not send %s", async (_name, value) => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    const amount = form.getByLabelText(/Nominal bruto/);

    if (value) await user.type(amount, value);
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));

    expect(amount).toBeInvalid();
    expect(sent).toEqual([]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("requires a name for a new instrument", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);

    await user.selectOptions(form.getByLabelText("Jenis transaksi"), "dividend");
    await user.selectOptions(form.getByLabelText("Sumber instrumen"), "manual");
    await user.type(form.getByLabelText("Nama instrumen"), "  ");
    await user.type(form.getByLabelText(/Nominal bruto/), "1000");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));

    expect(form.getByRole("alert")).toHaveTextContent("Nama instrumen manual perlu diisi.");
    expect(sent).toEqual([]);
  });

  it.each([
    ["conflict", "Jumlah penjualan atau pencairan melebihi unit yang tercatat."],
    ["outdated", "Data ini sudah diubah dari tempat lain."],
    ["unauthenticated", "Kamu perlu masuk dulu untuk melihat data ini."],
    ["rateLimited", "Terlalu banyak permintaan. Coba lagi dalam 1 menit."],
    ["unavailable", "Layanan Iuno sedang tidak tersedia."],
    ["offline", "API Iuno belum dapat dijangkau."],
  ] as const)("keeps the form and explains the problem: %s", async (name, message) => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText(/Nominal bruto/), "250000");
    server.use(...scenarios[name]());

    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));

    expect(await form.findByRole("alert")).toHaveTextContent(message);
    expect(form.getByLabelText(/Nominal bruto/)).toHaveValue("250000");
    expect(form.getByRole("button", { name: "Simpan transaksi" })).toBeEnabled();
    expect(screen.queryByText("Perubahan tersimpan")).toBeNull();
  });

  it("repeats the same key after a lost connection, and a new key once the form changes", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    const save = form.getByRole("button", { name: "Simpan transaksi" });
    await user.type(form.getByLabelText(/Nominal bruto/), "250000");
    server.use(...scenarios.offline());

    await user.click(save);
    await form.findByRole("alert");
    await user.click(save);
    await waitFor(() => expect(sent).toHaveLength(2));
    await waitFor(() => expect(save).toBeEnabled());
    await user.type(form.getByLabelText(/Catatan/), "x");
    await user.click(save);
    await waitFor(() => expect(sent).toHaveLength(3));

    expect(sent[1]?.key).toBe(sent[0]?.key);
    expect(sent[2]?.key).not.toBe(sent[0]?.key);
  });

  it("repeats the same key after the server took too long to answer", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText(/Nominal bruto/), "250000");
    server.use(http.post("*/v1/portfolio/transactions", () => delay("infinite")));
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), 100);
      return controller.signal;
    });

    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    expect(await form.findByRole("alert")).toHaveTextContent("Server terlalu lama menjawab.");

    timeout.mockRestore();
    server.use(...scenarios.success());
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    expect(await screen.findByText("Perubahan tersimpan")).toBeInTheDocument();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it.each([
    [{ path: ["body", "feeAmount"], code: "invalid_format", message: "Use a non-negative decimal" }, "Periksa isian ini: Biaya."],
    [{ path: ["body", "grossAmount"], code: "custom", message: "Gunakan sekitar 200000.00 untuk unit dan harga tersebut" }, "Gunakan sekitar 200000.00 untuk unit dan harga tersebut."],
  ])("names the field the API rejected", async (issue, message) => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText(/Nominal bruto/), "250000");
    server.use(...scenarios.rejected([issue]));
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    expect(await form.findByRole("alert")).toHaveTextContent(message);
  });

  it("sends one request while saving", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText(/Nominal bruto/), "250000");
    server.use(http.post("*/v1/portfolio/transactions", () => new Promise<HttpResponse<null>>(() => {})));

    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    const saving = await form.findByRole("button", { name: "Menyimpan…" });
    await user.click(saving);

    expect(saving).toBeDisabled();
    expect(form.getByRole("button", { name: "Batal" })).toBeDisabled();
    expect(sent).toHaveLength(1);
  });

  it("has no detectable accessibility problems", async () => {
    const { user } = await renderPortfolio();
    await openNewTransaction(user);
    await expectNoAxeViolations(screen.getByRole("dialog"));
  });
});

describe("changing an entry", () => {
  it("corrects the version that was shown", async () => {
    const { user } = await renderPortfolio();
    await user.click(row("Setoran awal").getByRole("button", { name: "Koreksi" }));
    const amount = dialog().getByLabelText(/Nominal bruto/);
    expect(amount).toHaveValue("500000.00");
    expect(dialog().getByLabelText("Waktu transaksi (WIB)")).toHaveValue("2026-12-20T10:00");

    await user.clear(amount);
    await user.type(amount, "450000");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));

    expect(await screen.findByText("Perubahan tersimpan")).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ method: "PUT", path: `/api/v1/portfolio/transactions/${deposit.id}`, ifMatch: `"${deposit.version}"`, body: { grossAmount: "450000", occurredAt: deposit.occurredAt } });
  });

  it("cancels an entry only after confirmation", async () => {
    const { user } = await renderPortfolio();
    await user.click(row("Setoran awal").getByRole("button", { name: "Batalkan" }));
    await user.click(dialog().getByRole("button", { name: "Kembali" }));
    expect(sent).toEqual([]);

    await user.click(row("Setoran awal").getByRole("button", { name: "Batalkan" }));
    await user.click(dialog().getByRole("button", { name: "Ya, batalkan" }));

    expect(await screen.findByText("Transaksi dibatalkan")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/Setoran awal/)).toBeNull());
    expect(sent[0]).toMatchObject({ method: "DELETE", ifMatch: `"${deposit.version}"` });
  });
});

describe("after a change", () => {
  const save = async (user: UserEvent) => {
    loaded = [];
    await user.click(dialog().getByRole("button", { name: "Simpan transaksi" }));
    await screen.findByText("Perubahan tersimpan");
  };

  it("reloads the ledger, and the catalog only when it grew", async () => {
    const { user } = await renderPortfolio();
    await user.type((await openNewTransaction(user)).getByLabelText(/Nominal bruto/), "1000");
    await save(user);
    await waitFor(() => expect([...loaded].sort()).toEqual(["/api/v1/portfolio/summary", "/api/v1/portfolio/transactions"]));

    const form = await openNewTransaction(user);
    await user.selectOptions(form.getByLabelText("Jenis transaksi"), "dividend");
    await user.selectOptions(form.getByLabelText("Sumber instrumen"), "manual");
    await user.type(form.getByLabelText("Nama instrumen"), "Reksa Baru");
    await user.type(form.getByLabelText(/Nominal bruto/), "1000");
    await save(user);
    await waitFor(() => expect(loaded).toContain("/api/v1/instruments"));
  });

  it("reloads the ledger when the entry turned out to be outdated", async () => {
    const { user } = await renderPortfolio();
    await user.click(row("Setoran awal").getByRole("button", { name: "Batalkan" }));
    server.use(...scenarios.outdated());
    loaded = [];
    await user.click(dialog().getByRole("button", { name: "Ya, batalkan" }));
    expect(await screen.findByText("Pembatalan gagal")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(loaded).toContain("/api/v1/portfolio/transactions"));
  });

  it("repeats the same key when a cancellation is confirmed again", async () => {
    const { user } = await renderPortfolio();
    await user.click(row("Setoran awal").getByRole("button", { name: "Batalkan" }));
    server.use(...scenarios.offline());
    for (const count of [1, 2]) {
      await user.click(await dialog().findByRole("button", { name: "Ya, batalkan" }));
      await waitFor(() => expect(sent).toHaveLength(count));
      await dialog().findByRole("button", { name: "Ya, batalkan" });
    }
    expect(sent[1]?.key).toBe(sent[0]?.key);
  });
});

describe("loading the page", () => {
  it("says so when only the catalog is missing, instead of calling it empty", async () => {
    server.use(http.get("*/v1/instruments", () => HttpResponse.error()));
    const { user } = await renderPortfolio();
    expect(await screen.findByRole("alert")).toHaveTextContent("Data terbaru belum dapat dimuat");
    const form = await openNewTransaction(user);
    await user.selectOptions(form.getByLabelText("Jenis transaksi"), "dividend");
    expect(form.getByText(/Katalog belum dapat dimuat/)).toBeInTheDocument();
  });

  it("does not call the ledger empty before it knows", async () => {
    server.use(http.get("*/v1/portfolio/summary", () => new Promise<HttpResponse<null>>(() => {})));
    renderPage(<Portfolio />);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat data…");
    expect(screen.queryByText(/masih kosong|Belum ada kepemilikan/)).toBeNull();
  });

  it("shows amounts, units, and times in one format", async () => {
    await renderPortfolio();
    expect(row("Setoran awal").getByText("20 Des 2026, 10.00 WIB")).toBeInTheDocument();
    expect(screen.getAllByText(/^\+Rp\s12\.500$/)[0]).toHaveClass("text-positive!");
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
    await user.type(dialog().getByLabelText(/Nominal bruto/), "1000");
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
    expect(dialog().getByLabelText("Jenis transaksi")).toHaveValue("cash_deposit");
  });

  it("does not call the newest entries everything there is", async () => {
    server.use(http.get("*/v1/portfolio/transactions", () => HttpResponse.json({ items: [deposit], pageInfo: { nextCursor: "abc", hasNextPage: true } })));
    await renderPortfolio();
    expect(document.querySelector("#transactions small")).toHaveTextContent("1 entri terbaru");
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("the history of one goal", () => {
  const goal = makeGoal({ name: "Dana pendidikan" });
  const linked = { ...deposit, goalId: goal.id };

  beforeEach(() => {
    server.use(...onboardingHandlers({ goals: [goal] }).handlers, ...ledgerHandlers({ summary, transactions: [subscription, linked], instruments: [moneyMarketFund] }));
    window.history.replaceState(null, "", `/portfolio?goal=${goal.id}#transactions`);
  });
  const count = () => document.querySelector("#transactions small");

  it("lists only what is linked to the goal, until everything is asked for", async () => {
    const { user } = await renderPortfolio();
    expect(count()).toHaveTextContent("1 entri");
    expect(await screen.findByText("Dana pendidikan")).toBeVisible();
    await expectNoAxeViolations(document.querySelector("#transactions")!.parentElement!);

    await user.click(screen.getByRole("button", { name: "Tampilkan semua transaksi" }));
    await waitFor(() => expect(count()).toHaveTextContent("2 entri"));
    expect(window.location.search).toBe("?tab=transactions");
    expect(screen.queryByRole("button", { name: "Tampilkan semua transaksi" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Transaksi terbaru" })).toHaveFocus();
  });

  it("keeps the link when the entry is corrected", async () => {
    const { user } = await renderPortfolio();
    await user.click(screen.getByRole("button", { name: "Koreksi" }));
    const amount = dialog().getByLabelText(/Nominal bruto/);
    await user.clear(amount);
    await user.type(amount, "300000");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([expect.objectContaining({ goalId: goal.id, grossAmount: "300000" })]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(count()).toHaveTextContent("1 entri");
  });

  it("does not call the ledger empty when only this goal has no transactions", async () => {
    server.use(...ledgerHandlers({ summary, transactions: [subscription], instruments: [moneyMarketFund] }));
    await renderPortfolio();
    expect(screen.getByText("Belum ada transaksi untuk tujuan ini")).toBeVisible();
    expect(screen.queryByText("Ledger masih kosong")).toBeNull();
  });

  it("ignores an address that names no goal", async () => {
    window.history.replaceState(null, "", "/portfolio?tab=transactions&goal=laptop");
    await renderPortfolio();
    expect(count()).toHaveTextContent("2 entri");
  });
});

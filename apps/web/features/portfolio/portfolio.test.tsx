import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit, moneyMarketFund } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { server } from "@/test/server";
import Portfolio from "./portfolio";

type Sent = { method: string; path: string; key: string | null; ifMatch: string | null; body: unknown };

/** Every change the page sent, in order. */
let sent: Sent[];

beforeEach(() => {
  sent = [];
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    if (request.method === "GET") return;
    const entry: Sent = { method: request.method, path: new URL(request.url).pathname, key: request.headers.get("Idempotency-Key"), ifMatch: request.headers.get("If-Match"), body: null };
    sent.push(entry);
    const text = await request.clone().text();
    entry.body = text ? JSON.parse(text) : null;
  });
});

async function renderPortfolio() {
  const user = userEvent.setup();
  // The product layout provides the landmark.
  const view = render(<Portfolio />, { wrapper: ({ children }) => <main>{children}</main> });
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
    expect(screen.getByText(/Gaji Desember/)).toBeInTheDocument();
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
    ["conflict", "The portfolio change conflicts with the current ledger."],
    ["outdated", "Transaksi ini sudah diubah dari tempat lain."],
    ["unauthenticated", "Sign in to use this resource."],
    ["rateLimited", "Too many requests were sent in the current time window."],
    ["unavailable", "The portfolio service is not configured for this process."],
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
    expect(sent[0]).toMatchObject({ method: "PUT", path: `/v1/portfolio/transactions/${deposit.id}`, ifMatch: `"${deposit.version}"`, body: { grossAmount: "450000", occurredAt: deposit.occurredAt } });
  });

  it("cancels an entry only after confirmation", async () => {
    const { user } = await renderPortfolio();
    await user.click(row("Setoran awal").getByRole("button", { name: "Batalkan" }));
    await user.click(dialog().getByRole("button", { name: "Kembali" }));
    expect(sent).toEqual([]);

    await user.click(row("Setoran awal").getByRole("button", { name: "Batalkan" }));
    await user.click(dialog().getByRole("button", { name: "Ya, batalkan" }));

    expect(await screen.findByText("Transaksi dibatalkan")).toBeInTheDocument();
    expect(screen.queryByText(/Setoran awal/)).toBeNull();
    expect(sent[0]).toMatchObject({ method: "DELETE", ifMatch: `"${deposit.version}"` });
  });
});

describe("loading the page", () => {
  it("does not call the ledger empty before it knows", async () => {
    server.use(http.get("*/v1/portfolio/summary", () => new Promise<HttpResponse<null>>(() => {})));
    render(<Portfolio />);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat data…");
    expect(screen.queryByText(/masih kosong|Belum ada kepemilikan/)).toBeNull();
  });

  it("shows amounts, units, and times in one format", async () => {
    await renderPortfolio();
    expect(row("Setoran awal").getByText("20 Des 2026, 10.00 WIB")).toBeInTheDocument();
    expect(screen.getByText("131,2804 unit")).toBeInTheDocument();
    expect(screen.getByText("Harga 20 Des 2026")).toBeInTheDocument();
    expect(screen.getAllByText(/^\+Rp\s12\.500$/)[0]).toHaveClass("text-positive!");
  });

  it("explains an empty ledger", async () => {
    server.use(...scenarios.empty());
    await renderPortfolio();
    expect(screen.getByRole("heading", { name: "Ledger masih kosong" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Belum ada kepemilikan" })).toBeInTheDocument();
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

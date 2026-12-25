import { act, screen, waitFor, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit, moneyMarketFund, subscription, summary } from "@/test/fixtures";
import { makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { choose, dialog, openDetails, openNewTransaction, renderPortfolio } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { TYPE_LABELS, type TransactionType } from "./transaction-types";

const requests = recordRequests();
const goal = makeGoal({ name: "Dana pendidikan" });

beforeEach(() => {
  window.history.replaceState(null, "", "/portfolio?tab=transactions");
  server.use(...onboardingHandlers({ goals: [goal] }).handlers);
});
afterEach(() => { act(() => { toast.dismiss(); }); });

const saveButton = () => dialog().getByRole("button", { name: "Simpan transaksi" });
const isSaved = async () => {
  expect(await screen.findByText("Perubahan tersimpan")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
};

describe("every type of transaction", () => {
  const AMOUNT: Record<TransactionType, string> = {
    buy: "Nominal pembelian", sell: "Nominal penjualan", subscription: "Nominal pembelian", redemption: "Nominal pencairan", dividend: "Nominal dividen",
    coupon: "Nominal kupon", fee: "Nominal biaya", tax: "Nominal pajak", cash_deposit: "Nominal setoran", cash_withdrawal: "Nominal penarikan",
  };
  const PRICE: Partial<Record<TransactionType, string>> = { buy: "Harga per unit", sell: "Harga per unit", subscription: "NAB per unit", redemption: "NAB per unit" };
  const ABOUT_AN_INSTRUMENT: TransactionType[] = ["buy", "sell", "subscription", "redemption", "dividend", "coupon"];

  it.each(Object.keys(TYPE_LABELS) as TransactionType[])("records %s with only what belongs to it", async (type) => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    if (type !== "cash_deposit") await choose(user, "Jenis transaksi", TYPE_LABELS[type]);

    const hasInstrument = ABOUT_AN_INSTRUMENT.includes(type);
    const price = PRICE[type];
    expect(form.queryByRole("combobox", { name: "Instrumen" }) !== null).toBe(hasInstrument);
    expect(form.queryByLabelText(/^Biaya/) !== null).toBe(hasInstrument);
    expect(form.queryByLabelText(/^Pajak/) !== null).toBe(hasInstrument);
    expect(form.queryByLabelText("Jumlah unit") !== null).toBe(price !== undefined);

    if (hasInstrument) await user.click(form.getByRole("option", { name: /Test Money Market Fund/ }));
    if (price) {
      await user.type(form.getByLabelText("Jumlah unit"), "10,5");
      await user.type(form.getByLabelText(price), "2000");
      expect(form.getByLabelText(AMOUNT[type])).toHaveValue("21.000");
    } else await user.type(form.getByLabelText(AMOUNT[type]), "21000");
    if (hasInstrument) await user.type(form.getByLabelText(/^Biaya/), "500");
    await user.click(saveButton());

    await isSaved();
    expect(requests.sent).toHaveLength(1);
    expect(requests.changes).toMatchObject([{ entity: "transaction", operation: "create" }]);
    expect(requests.changes[0]).toHaveProperty("data", {
      type, currency: "IDR", grossAmount: "21000", feeAmount: hasInstrument ? "500" : "0", taxAmount: "0", occurredAt: expect.any(String),
      ...(hasInstrument ? { instrumentId: moneyMarketFund.id } : {}),
      ...(price ? { quantity: "10.5", unitPrice: "2000" } : {}),
    });
  });
});

describe("units, price, and amount", () => {
  async function openSubscription() {
    const view = await renderPortfolio();
    const form = await openNewTransaction(view.user);
    await choose(view.user, "Jenis transaksi", "Subscription reksa dana");
    await view.user.click(form.getByRole("option", { name: /Test Money Market Fund/ }));
    return { ...view, form, units: form.getByLabelText("Jumlah unit"), price: form.getByLabelText("NAB per unit"), amount: form.getByLabelText("Nominal pembelian") };
  }
  const CALCULATED = /^Dihitung dari dua isian lain/;

  it("fills in the third one, says so, and keeps following the other two", async () => {
    const { user, form, units, price, amount } = await openSubscription();
    await user.type(amount, "200000");
    expect(form.queryByText(CALCULATED)).toBeNull();
    await user.type(price, "1523,4567");
    expect(units).toHaveValue("131,2804");
    expect(units).toHaveAccessibleDescription(CALCULATED);

    await user.clear(amount);
    await user.type(amount, "400000");
    expect(units).toHaveValue("262,5608");
    await user.click(saveButton());
    await isSaved();
    expect(requests.changes[0]).toMatchObject({ data: { quantity: "262.5608", unitPrice: "1523.4567", grossAmount: "400000" } });
  });

  it("does not change what was typed", async () => {
    const { user, form, units, price, amount } = await openSubscription();
    await user.type(units, "131,2804");
    await user.type(price, "1523,4567");
    expect(amount).toHaveAccessibleDescription(CALCULATED);
    // The statement of the provider rounds differently.
    await user.clear(amount);
    await user.type(amount, "200001");
    expect(form.queryByText(CALCULATED)).toBeNull();
    expect(units).toHaveValue("131,2804");
    expect(price).toHaveValue("1.523,4567");
  });

  it("offers the right amount for a typing error", async () => {
    const { user, form, units, price, amount } = await openSubscription();
    await user.type(units, "131,2804");
    await user.type(price, "1523,4567");
    await user.clear(amount);
    await user.type(amount, "20000");
    await user.click(saveButton());
    expect(await form.findByText(/Tidak cocok dengan unit × harga/)).toBeInTheDocument();
    expect(amount).toBeInvalid();
    expect(requests.sent).toEqual([]);

    await user.click(form.getByRole("button", { name: /^Pakai Rp/ }));
    expect(amount).toHaveValue("200.000");
    await user.click(saveButton());
    await isSaved();
  });
});

describe("what is missing or wrong", () => {
  it("is named at each field, and nothing is sent", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Beli saham/obligasi");
    await user.click(saveButton());
    for (const message of ["Pilih instrumennya, atau catat sebagai instrumen baru.", "Isi jumlah unitnya.", "Isi harga per unitnya.", "Isi nominalnya."]) expect(await form.findByText(message)).toBeInTheDocument();
    expect(form.getByRole("combobox", { name: "Instrumen" })).toHaveFocus();
    expect(requests.sent).toEqual([]);
    await expectNoAxeViolations(screen.getByRole("dialog"));

    // Another type starts without the old complaints.
    await choose(user, "Jenis transaksi", "Penarikan kas");
    expect(form.queryByText("Isi nominalnya.")).toBeNull();
  });

  it("includes a time that has not come yet", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText("Nominal setoran"), "1000");
    const time = form.getByLabelText("Waktu transaksi (WIB)");
    await user.clear(time);
    await user.type(time, "2099-01-01T10:00");
    await user.click(saveButton());
    expect(await form.findByText(/Waktunya belum terjadi/)).toBeInTheDocument();
    expect(requests.sent).toEqual([]);
  });

  it("does not let anything but a number into the amount", async () => {
    const { user } = await renderPortfolio();
    const amount = (await openNewTransaction(user)).getByLabelText("Nominal setoran");
    await user.type(amount, "-a1000,555");
    expect(amount).toHaveValue("1.000,55");
  });
});

describe("the instrument", () => {
  const FUNDS = [moneyMarketFund, { ...moneyMarketFund, id: "00000000-0000-4000-8000-000000000002", externalId: "test:bond", name: "Obligasi Negara FR0100", assetClass: "government_bond" as const, symbol: "FR0100" }];
  beforeEach(() => server.use(...ledgerHandlers({ summary, transactions: [deposit], instruments: FUNDS })));

  it("is found by typing, and can be chosen again", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Dividen");
    await user.type(form.getByRole("combobox", { name: "Instrumen" }), "fr01");
    expect(form.queryByRole("option", { name: /Test Money Market Fund/ })).toBeNull();
    await user.keyboard("{Enter}");
    expect(form.getByText("Obligasi Negara FR0100")).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Ganti instrumen" }));
    expect(form.getByRole("combobox", { name: "Instrumen" })).toHaveFocus();
  });

  it("is only recorded as new after what looks like it was offered", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Subscription reksa dana");
    await user.type(form.getByRole("combobox", { name: "Instrumen" }), "Money Market Baru");
    await user.click(form.getByRole("option", { name: "Catat “Money Market Baru” sebagai instrumen baru" }));
    expect(form.getByLabelText("Nama instrumen")).toHaveValue("Money Market Baru");
    expect(form.getByLabelText("Nama instrumen")).toHaveFocus();
    expect(form.getByText(/^Mirip dengan yang sudah ada/)).toBeInTheDocument();
    await expectNoAxeViolations(screen.getByRole("dialog"));

    await user.click(form.getByRole("button", { name: "Pakai Test Money Market Fund" }));
    expect(form.queryByLabelText("Nama instrumen")).toBeNull();
    await user.type(form.getByLabelText("Jumlah unit"), "10");
    await user.type(form.getByLabelText("NAB per unit"), "1000");
    await user.click(saveButton());
    await isSaved();
    expect(requests.changes[0]).toMatchObject({ data: { instrumentId: moneyMarketFund.id } });
  });

  it("cannot be recorded twice under the same name or symbol", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Kupon");
    await user.click(form.getByRole("option", { name: "Catat instrumen baru" }));
    await user.type(form.getByLabelText("Nama instrumen"), "Surat utang");
    await user.type(form.getByLabelText(/^Kode/), "fr0100");
    await user.type(form.getByLabelText("Nominal kupon"), "1000");
    await user.click(saveButton());
    expect(await form.findByText(/^Instrumen ini sudah ada di katalog sebagai Obligasi Negara FR0100/)).toBeInTheDocument();
    expect(requests.sent).toEqual([]);
  });

  it("is sent with its class and an ID of its own", async () => {
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Subscription reksa dana");
    await user.click(form.getByRole("option", { name: "Catat instrumen baru" }));
    await user.click(saveButton());
    expect(await form.findByText("Isi nama instrumennya.")).toBeInTheDocument();

    await user.type(form.getByLabelText("Nama instrumen"), "Dana Saham Unggulan");
    await choose(user, "Kelas aset", "Reksa dana saham");
    await user.type(form.getByLabelText("Jumlah unit"), "10");
    await user.type(form.getByLabelText("NAB per unit"), "1000");
    server.use(...scenarios.offline());
    await user.click(saveButton());
    await form.findByRole("alert");
    await user.click(saveButton());
    await waitFor(() => expect(requests.sent).toHaveLength(2));
    expect(requests.changes[0]).toMatchObject({ data: { instrument: { externalId: expect.stringMatching(/^manual:dana-saham-unggulan:/), assetClass: "equity_fund", name: "Dana Saham Unggulan" } } });
    expect(requests.sent[1]).toEqual(requests.sent[0]);
  });

  it("can still be recorded while the catalog cannot be loaded", async () => {
    server.use(http.get("*/v1/instruments", () => HttpResponse.error()));
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Dividen");
    expect(form.getByText(/^Katalog belum dapat dimuat/)).toBeInTheDocument();
    expect(form.getByRole("option", { name: "Catat instrumen baru" })).toBeInTheDocument();
  });
});

describe("saving", () => {
  async function openDeposit() {
    const view = await renderPortfolio();
    const form = await openNewTransaction(view.user);
    await view.user.type(form.getByLabelText("Nominal setoran"), "250000,50");
    return { ...view, form };
  }

  it("shows the new entry in the list, linked to its goal", async () => {
    const { user, form } = await openDeposit();
    await user.type(form.getByLabelText(/^Catatan/), "Gaji Desember");
    await choose(user, /^Untuk tujuan/, "Dana pendidikan");
    await user.click(saveButton());
    await isSaved();
    expect(await screen.findByText("Gaji Desember")).toBeInTheDocument();
    expect(requests.changes[0]).toMatchObject({ data: { grossAmount: "250000.50", notes: "Gaji Desember", goalId: goal.id } });
    expect(screen.getByRole("link", { name: "Catat transaksi" })).toHaveFocus();
    // The list that the user was looking at is still open.
    expect(window.location.search).toBe("?tab=transactions");
  });

  it("reloads the ledger, and the catalog only when it grew", async () => {
    const { user } = await openDeposit();
    requests.loaded = [];
    await user.click(saveButton());
    await isSaved();
    const paths = () => requests.loaded.map((path) => path.replace(/\?.*/, ""));
    await waitFor(() => expect(paths()).toEqual(expect.arrayContaining(["/api/v1/portfolio/summary", "/api/v1/portfolio/transactions", "/api/v1/goals"])));
    expect(paths()).not.toContain("/api/v1/instruments");

    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Dividen");
    await user.click(form.getByRole("option", { name: "Catat instrumen baru" }));
    await user.type(form.getByLabelText("Nama instrumen"), "Saham Baru");
    await user.type(form.getByLabelText("Nominal dividen"), "1000");
    await user.click(saveButton());
    await waitFor(() => expect(paths()).toContain("/api/v1/instruments"));
  });

  it.each([
    ["conflict", "Jumlah penjualan atau pencairan melebihi unit yang tercatat."],
    ["unauthenticated", "Kamu perlu masuk dulu untuk melihat data ini."],
    ["rateLimited", "Terlalu banyak permintaan. Coba lagi dalam 1 menit."],
    ["unavailable", "Iuno belum bisa dihubungi."],
    ["offline", "Iuno belum bisa dihubungi."],
  ] as const)("keeps the form and explains the problem: %s", async (name, message) => {
    const { user, form } = await openDeposit();
    server.use(...scenarios[name]());
    await user.click(saveButton());
    expect(await form.findByRole("alert")).toHaveTextContent(message);
    expect(form.getByLabelText("Nominal setoran")).toHaveValue("250.000,50");
    expect(saveButton()).toBeEnabled();
    expect(screen.queryByText("Perubahan tersimpan")).toBeNull();
  });

  it("puts what the API rejected at its field", async () => {
    const { user, form } = await openDeposit();
    server.use(...scenarios.rejected([{ path: ["data", "goalId"], code: "custom", message: "Tujuan ini tidak ditemukan atau sudah diarsipkan." }]));
    await user.click(saveButton());
    expect(await form.findByText("Tujuan ini tidak ditemukan atau sudah diarsipkan.")).toBeInTheDocument();
    expect(form.getByRole("combobox", { name: /^Untuk tujuan/ })).toHaveFocus();
    expect(form.queryByRole("alert")).toBeNull();
  });

  it("repeats the same change after a lost connection, and makes a new one once the form changes", async () => {
    const { user, form } = await openDeposit();
    server.use(...scenarios.offline());
    await user.click(saveButton());
    await form.findByRole("alert");
    await user.click(saveButton());
    await waitFor(() => expect(requests.sent).toHaveLength(2));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.type(form.getByLabelText(/^Catatan/), "x");
    await user.click(saveButton());
    await waitFor(() => expect(requests.sent).toHaveLength(3));
    expect(requests.sent[1]).toEqual(requests.sent[0]);
    expect(requests.changes[2]?.id).not.toBe(requests.changes[0]?.id);
  });

  it("repeats the same change after the server took too long to answer", async () => {
    const { user, form } = await openDeposit();
    server.use(http.post("*/v1/sync/batch", () => delay("infinite")));
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), 100);
      return controller.signal;
    });
    await user.click(saveButton());
    expect(await form.findByRole("alert")).toHaveTextContent("Server terlalu lama menjawab.");

    timeout.mockRestore();
    server.use(...scenarios.success());
    await user.click(saveButton());
    await isSaved();
    expect(requests.sent).toHaveLength(2);
    expect(requests.sent[1]).toEqual(requests.sent[0]);
  });

  it("sends one request however often the button is pressed, and stays open", async () => {
    const { user, form } = await openDeposit();
    server.use(http.post("*/v1/sync/batch", () => new Promise<HttpResponse<null>>(() => {})));
    const save = saveButton();
    act(() => { save.click(); save.click(); });
    const saving = await form.findByRole("button", { name: "Menyimpan…" });
    await user.click(saving);
    await user.keyboard("{Escape}");
    expect(saving).toBeDisabled();
    expect(form.getByRole("button", { name: "Batal" })).toBeDisabled();
    expect(requests.sent).toHaveLength(1);
  });
});

describe("a correction", () => {
  it("starts from the entry with all its decimals and names the version it changes", async () => {
    const recommendationId = "00000000-0000-4000-8000-0000000000bb";
    const linked = { ...subscription, notes: "Reksa dana pertama", goalId: goal.id, recommendationId, feeAmount: "1500.00", version: 4 };
    server.use(...ledgerHandlers({ summary, transactions: [linked], instruments: [moneyMarketFund] }));
    const { user } = await renderPortfolio();
    await user.click((await openDetails(user, "Reksa dana pertama")).getByRole("button", { name: "Koreksi" }));
    const form = dialog();
    expect(form.getByLabelText("Jumlah unit")).toHaveValue("131,2804");
    expect(form.getByLabelText("NAB per unit")).toHaveValue("1.523,4567");
    expect(form.getByLabelText("Nominal pembelian")).toHaveValue("200.000");
    expect(form.getByLabelText(/^Biaya/)).toHaveValue("1.500");
    expect(form.getByLabelText("Waktu transaksi (WIB)")).toHaveValue("2026-12-20T10:00");
    expect(form.getByRole("combobox", { name: /^Untuk tujuan/ })).toHaveTextContent("Dana pendidikan");

    // All three were recorded, so none of them follows the others.
    await user.clear(form.getByLabelText("Jumlah unit"));
    await user.type(form.getByLabelText("Jumlah unit"), "131,2805");
    expect(form.getByLabelText("Nominal pembelian")).toHaveValue("200.000");
    await user.click(form.getByRole("button", { name: "Simpan koreksi" }));
    await isSaved();
    expect(requests.changes[0]).toMatchObject({
      operation: "update", entityId: linked.id, base: { version: 4 },
      data: { type: "subscription", instrumentId: moneyMarketFund.id, quantity: "131.2805", unitPrice: "1523.4567", grossAmount: "200000", feeAmount: "1500", occurredAt: linked.occurredAt, goalId: goal.id, recommendationId, notes: "Reksa dana pertama" },
    });
    await waitFor(() => expect(screen.getByRole("button", { name: /Test Money Market Fund/ })).toHaveFocus());
  });

  it("says that the user has to choose when the entry was changed somewhere else", async () => {
    const { user } = await renderPortfolio();
    await user.click((await openDetails(user, "Setoran awal")).getByRole("button", { name: "Koreksi" }));
    server.use(...scenarios.outdated());
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    expect(await screen.findByText("Perlu kamu pilih")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps an instrument that is not in the catalog on screen, and can drop the goal", async () => {
    server.use(...ledgerHandlers({ summary, transactions: [{ ...subscription, notes: "Lama", goalId: "00000000-0000-4000-8000-0000000000aa" }], instruments: [] }));
    const { user } = await renderPortfolio();
    await user.click((await openDetails(user, "Lama")).getByRole("button", { name: "Koreksi" }));
    expect(dialog().getByText("Test Money Market Fund")).toBeInTheDocument();
    expect(dialog().getByRole("combobox", { name: /^Untuk tujuan/ })).toHaveTextContent("Tujuan di arsip");
    await choose(user, /^Untuk tujuan/, "Tidak ditautkan");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    await isSaved();
    expect(requests.changes[0]).not.toHaveProperty("data.goalId");
  });

  it("keeps a fee that a deposit was recorded with", async () => {
    server.use(...ledgerHandlers({ summary, transactions: [{ ...deposit, feeAmount: "2500.00" }], instruments: [] }));
    const { user } = await renderPortfolio();
    await user.click((await openDetails(user, "Setoran awal")).getByRole("button", { name: "Koreksi" }));
    expect(within(screen.getByRole("dialog")).getByLabelText(/^Biaya/)).toHaveValue("2.500");
  });
});

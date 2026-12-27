import "fake-indexeddb/auto";
import { act, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/ui/toast";
import { leaveFor } from "@/lib/auth/leave";
import { countUnsent } from "@/lib/offline/queue";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit, moneyMarketFund, subscription, summary } from "@/test/fixtures";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { problem } from "@/test/problems";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { choose, dialog, openNewTransaction, renderPortfolio } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { refuseBatch } from "@/test/sync-server";

vi.mock("@/lib/auth/leave");
const requests = recordRequests();
beforeEach(async () => {
  window.history.replaceState(null, "", "/portfolio?tab=transactions");
  await prepareDevice();
});
afterEach(() => { act(() => { toast.dismiss(); }); });

const goOffline = () => server.use(refuseBatch(() => HttpResponse.error()));
const waiting = () => within(screen.getByRole("region", { name: /^Belum terkirim/ }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const rowOf = (note: string) => screen.getAllByRole("row").find((row) => row.textContent.includes(note))!;
const openRow = async (user: UserEvent, note: string) => { await user.click(within(rowOf(note)).getByRole("button")); return dialog(); };

describe("without a connection", () => {
  it("keeps a new transaction apart from the totals until the server has it", async () => {
    const { user } = await renderPortfolio();
    goOffline();
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText("Nominal setoran"), "750000");
    await user.type(form.getByLabelText(/^Catatan/), "Bonus");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    await closed();
    expect(await screen.findByText("Tersimpan di perangkat ini")).toBeVisible();
    expect(await screen.findByRole("listitem", { name: "Setoran kas" })).toHaveTextContent(/Rp\s750\.000.*Bonus.*Belum terkirim/);
    // The list and the amounts are still what the server knows.
    expect(screen.getByText(/^Belum termasuk 1 perubahan transaksi yang belum terkirim/)).toBeVisible();
    expect(screen.queryAllByRole("row").some((row) => row.textContent.includes("Bonus"))).toBe(false);
    await expectNoAxeViolations(document.body);
  });

  it("goes on from the last correction, and sends all of it as one", async () => {
    const { user } = await renderPortfolio();
    await leaveChange({ entity: "transaction", seen: deposit, data: depositOf("111000", { notes: "Setoran awal" }) });
    await waitFor(() => expect(rowOf("Setoran awal")).toHaveTextContent("Koreksi belum terkirim"));
    const panel = await openRow(user, "Setoran awal");
    expect(panel.getByRole("status")).toHaveTextContent(/masih versi server/);
    await user.click(panel.getByRole("button", { name: "Koreksi" }));
    expect(dialog().getByLabelText("Nominal setoran")).toHaveValue("111.000");
    await user.clear(dialog().getByLabelText("Nominal setoran"));
    await user.type(dialog().getByLabelText("Nominal setoran"), "222000");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    await closed();
    expect(await screen.findByText("Perubahan tersimpan")).toBeVisible();
    expect(requests.changes).toMatchObject([{ operation: "update", entityId: deposit.id, base: { version: deposit.version, data: { grossAmount: "500000" } }, data: { grossAmount: "222000" } }]);
    await waitFor(() => expect(rowOf("Setoran awal")).toHaveTextContent(/Rp\s222\.000/));
    expect(screen.queryByRole("region", { name: /^Belum terkirim/ })).toBeNull();
    expect(screen.queryByText(/^Belum termasuk/)).toBeNull();
  });

  it("comes back without an empty form when the session was over", async () => {
    window.history.replaceState(null, "", "/portfolio?tab=transactions&add=transaction");
    const { user } = await renderPortfolio();
    const form = within(await screen.findByRole("dialog"));
    server.use(http.get("*/api/auth/get-session", () => HttpResponse.json(null)), refuseBatch((request) => problem(request, 401, "AUTHENTICATION_REQUIRED", "Sign in to use this resource.")));
    await user.type(form.getByLabelText("Nominal setoran"), "750000");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login?next=%2Fportfolio%3Ftab%3Dtransactions&expired=1"));
    expect(await countUnsent()).toBe(1);
  });

  it("shows that a cancellation is still to come, and offers no second one", async () => {
    const { user } = await renderPortfolio();
    goOffline();
    await user.click((await openRow(user, "Setoran awal")).getByRole("button", { name: "Batalkan transaksi" }));
    await user.click(await dialog().findByRole("button", { name: "Ya, batalkan" }));
    await closed();
    await waitFor(() => expect(rowOf("Setoran awal")).toHaveTextContent("Pembatalan belum terkirim"));
    const panel = await openRow(user, "Setoran awal");
    expect(panel.queryByRole("button", { name: "Batalkan transaksi" })).toBeNull();
    expect(panel.getByRole("button", { name: "Koreksi" })).toBeEnabled();
  });

  it("offers an instrument that only exists in another transaction that waits", async () => {
    const instrument = { externalId: "manual:dana-baru:1", assetClass: "money_market_fund" as const, name: "Dana Baru", issuerOrManager: "Dicatat manual" };
    await leaveChange({ entity: "transaction", data: { ...depositOf("1000"), type: "subscription", instrument, quantity: "1", unitPrice: "1000" } });
    const { user } = await renderPortfolio();
    const form = await openNewTransaction(user);
    await choose(user, "Jenis transaksi", "Dividen");
    // The list follows the device, which can answer after the form is open.
    await user.click(await form.findByRole("option", { name: /^Dana Baru/ }));
    expect(form.getByText("Dana Baru")).toBeVisible();
    await user.type(form.getByLabelText("Nominal dividen"), "50");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    await closed();
    // The one that waited first goes first.
    expect(requests.changes).toMatchObject([{ data: { type: "subscription", instrument } }, { data: { type: "dividend", instrument } }]);
    expect(requests.changes[1]).not.toHaveProperty("data.instrumentId");
  });
});

it("is not listed as waiting while its form is still sending it", async () => {
  const { user } = await renderPortfolio();
  let answer = () => {};
  server.use(http.post("*/v1/sync/batch", () => new Promise<undefined>((resolve) => { answer = () => resolve(undefined); })));
  const form = await openNewTransaction(user);
  await user.type(form.getByLabelText("Nominal setoran"), "750000");
  await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
  await waitFor(() => expect(requests.changes).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await countUnsent()).toBe(1);
  expect(screen.queryByText(/^Belum terkirim/)).toBeNull();
  expect(screen.queryByText(/^Belum termasuk/)).toBeNull();
  answer();
  await closed();
  expect(await countUnsent()).toBe(0);
});

describe("a refusal", () => {
  it("stays in the form of a new transaction, and leaves nothing behind when that is closed", async () => {
    const { user } = await renderPortfolio();
    server.use(...scenarios.conflict());
    const form = await openNewTransaction(user);
    await user.type(form.getByLabelText("Nominal setoran"), "750000");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    expect(await form.findByRole("alert")).toHaveTextContent("melebihi unit yang tercatat");
    await user.click(form.getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("region", { name: /^Belum terkirim/ })).toBeNull();
    expect(await countUnsent()).toBe(0);
  });

  it("does not lose what had been waiting before the form was opened", async () => {
    await leaveChange({ entity: "transaction", seen: subscription, data: { ...depositOf("200000"), type: "subscription", instrumentId: moneyMarketFund.id, quantity: "100", unitPrice: "2000", notes: "Sebelumnya" } });
    server.use(...scenarios.conflict(), ...ledgerHandlers({ summary, transactions: [subscription, deposit], instruments: [moneyMarketFund] }));
    const { user } = await renderPortfolio();
    await screen.findByRole("region", { name: /^Belum terkirim/ });
    await user.click(waiting().getByRole("button", { name: "Ubah" }));
    const note = dialog().getByLabelText(/^Catatan/);
    await user.clear(note);
    await user.type(note, "Sesudahnya");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent("melebihi unit yang tercatat");
    await user.click(dialog().getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(waiting().getByRole("listitem")).toHaveTextContent(/Sesudahnya.*Perlu diperbaiki.*melebihi unit yang tercatat/));
  });
});

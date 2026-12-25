import "fake-indexeddb/auto";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { reportNoAnswer } from "@/lib/offline/connection";
import { expectNoAxeViolations } from "@/test/axe";
import { deposit, subscription } from "@/test/fixtures";
import { journalHandlers, makeEntry } from "@/test/journal-handlers";
import { depositOf, leaveChange, prepareDevice, thoughtOf } from "@/test/queue";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { refuseBatch } from "@/test/sync-server";
import { Sync } from "./sync";

const requests = recordRequests();
beforeEach(prepareDevice);
afterEach(() => { act(() => { toast.dismiss(); }); });

async function open() {
  const view = renderPage(<><Sync /><Toaster /></>);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user: userEvent.setup(), ...view };
}
const section = (name: string) => within(screen.getByRole("region", { name: new RegExp(`^${name} \\(\\d+\\)$`) }));
const EMPTY = { name: "Semua perubahan sudah terkirim" };

describe("without changes that wait", () => {
  it("says so, and what will be here", async () => {
    await open();
    expect(screen.getByRole("heading", EMPTY)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Kirim sekarang" })).toBeNull();
    await expectNoAxeViolations(document.body);
    act(reportNoAnswer);
    expect(screen.getByText(/tetap bisa mencatat transaksi dan menulis jurnal/)).toBeVisible();
  });
});

describe("changes that wait", () => {
  it("are listed by what is needed, each with what it is about", async () => {
    await leaveChange({ entity: "transaction", data: depositOf("250000.5", { notes: "Gaji" }) });
    await leaveChange({ entity: "journal_entry", data: thoughtOf("Beli dana kas dulu.") });
    await leaveChange({ entity: "transaction", seen: subscription, data: null }, { code: "PORTFOLIO_CONFLICT", message: "Unitnya sudah dijual." });
    await leaveChange({ entity: "journal_entry", seen: makeEntry({ thesis: "Lama." }), data: thoughtOf("Baru.") }, "conflict");
    await open();

    const waiting = section("Menunggu dikirim");
    expect(waiting.getAllByRole("listitem")).toHaveLength(2);
    expect(waiting.getByRole("listitem", { name: "Setoran kas" })).toHaveTextContent(/Rp\s250\.000,5.*Transaksi baru, 24 Des 2026.*Gaji.*Belum terkirim/);
    expect(waiting.getByRole("listitem", { name: "Beli dana kas dulu." })).toHaveTextContent(/Jurnal baru/);
    // The transaction that is going to be cancelled, not one without a name.
    const failed = section("Perlu diperbaiki").getByRole("listitem", { name: subscription.instrument!.name });
    expect(failed).toHaveTextContent(/Pembatalan, Subscription reksa dana.*Unitnya sudah dijual\./);
    expect(within(failed).queryByRole("button", { name: "Perbaiki" })).toBeNull();
    expect(within(failed).getByRole("button", { name: "Coba lagi" })).toBeEnabled();
    // Both versions are safe on the server, so there is nothing to send or throw away.
    const conflict = section("Perlu kamu pilih").getByRole("listitem", { name: "Baru." });
    expect(conflict).toHaveTextContent(/juga diubah dari tempat lain/);
    expect(within(conflict).queryByRole("button")).toBeNull();
    await expectNoAxeViolations(document.body);
  });

  it("can be thrown away and brought back", async () => {
    await leaveChange({ entity: "transaction", data: depositOf("1000") });
    await leaveChange({ entity: "transaction", data: depositOf("2000") });
    const { user } = await open();
    const amounts = () => section("Menunggu dikirim").getAllByRole("listitem").map((item) => /Rp\s([\d.]+)/.exec(item.textContent!)![1]);
    await user.click(section("Menunggu dikirim").getAllByRole("button", { name: "Buang" })[0]!);
    await waitFor(() => expect(amounts()).toEqual(["2.000"]));
    expect(screen.getByRole("heading", { name: /^Menunggu dikirim/ })).toHaveFocus();
    act(reportNoAnswer);
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(amounts()).toEqual(["2.000", "1.000"]));

    for (const left of [1, 0]) {
      await user.click(section("Menunggu dikirim").getAllByRole("button", { name: "Buang" })[0]!);
      await waitFor(() => expect(screen.queryAllByRole("button", { name: "Buang" })).toHaveLength(left));
    }
    expect(screen.getByRole("heading", EMPTY)).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(requests.sent).toEqual([]);
  });

  it("are sent with the button, also what failed before", async () => {
    await leaveChange({ entity: "transaction", data: depositOf("1000") }, { code: "PORTFOLIO_CONFLICT" });
    await leaveChange({ entity: "transaction", data: depositOf("2000") });
    const { user } = await open();
    server.use(refuseBatch(() => HttpResponse.error()));
    await user.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    expect(await screen.findByText(/tetap aman di perangkat ini/)).toBeVisible();
    await waitFor(() => expect(section("Menunggu dikirim").getAllByRole("listitem")).toHaveLength(2));
    expect(requests.changes).toHaveLength(2);
  });
});

describe("a change that the server refused", () => {
  it("opens with what was typed and what is wrong, and is sent once it is corrected", async () => {
    const change = await leaveChange({ entity: "transaction", data: depositOf("250000", { notes: "Gaji" }) }, { issues: [{ path: ["data", "goalId"], code: "custom", message: "Tujuan ini sudah diarsipkan." }] });
    const { user } = await open();
    expect(section("Perlu diperbaiki").getByRole("listitem")).toHaveTextContent("Tujuan ini sudah diarsipkan.");
    await user.click(section("Perlu diperbaiki").getByRole("button", { name: "Perbaiki" }));
    const form = dialog();
    expect(form.getByRole("heading", { name: "Perbaiki transaksi" })).toBeVisible();
    expect(form.getByLabelText("Nominal setoran")).toHaveValue("250.000");
    expect(form.getByRole("combobox", { name: /^Untuk tujuan/ })).toHaveAccessibleDescription(/^Tujuan ini sudah diarsipkan\./);
    await expectNoAxeViolations(screen.getByRole("dialog"));

    await user.clear(form.getByLabelText("Nominal setoran"));
    await user.type(form.getByLabelText("Nominal setoran"), "300000");
    await user.click(form.getByRole("button", { name: "Simpan transaksi" }));
    expect(await screen.findByText("Perubahan tersimpan")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("heading", EMPTY)).toBeVisible());
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(requests.changes).toMatchObject([{ operation: "create", entityId: change.entityId, data: { grossAmount: "300000", notes: "Gaji" } }]);
  });

  it("can be thrown away instead", async () => {
    await leaveChange({ entity: "transaction", data: depositOf("250000") }, { code: "PORTFOLIO_CONFLICT", message: "Kasnya tidak cukup." });
    const { user } = await open();
    await user.click(section("Perlu diperbaiki").getByRole("button", { name: "Buang" }));
    expect(await screen.findByRole("heading", EMPTY)).toBeVisible();
    expect(requests.changes).toEqual([]);
  });

  it("explains a general refusal in the form, until it is sent again", async () => {
    await leaveChange({ entity: "transaction", seen: deposit, data: depositOf("9") }, { code: "PORTFOLIO_CONFLICT", message: "Kasnya tidak cukup." });
    const { user } = await open();
    await user.click(section("Perlu diperbaiki").getByRole("button", { name: "Perbaiki" }));
    expect(dialog().getByRole("heading", { name: "Koreksi transaksi" })).toBeVisible();
    expect(dialog().getByRole("alert")).toHaveTextContent("Kasnya tidak cukup.");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    expect(await screen.findByText("Perubahan tersimpan")).toBeVisible();
    expect(requests.changes).toMatchObject([{ operation: "update", entityId: deposit.id, base: { version: deposit.version } }]);
  });

  it("can be a journal entry", async () => {
    const { handlers, state } = journalHandlers();
    server.use(...handlers);
    await leaveChange({ entity: "journal_entry", data: thoughtOf("Beli dulu.") }, { issues: [{ path: ["data", "transactionId"], code: "custom", message: "Transaksi ini tidak ditemukan." }] });
    const { user } = await open();
    await user.click(await section("Perlu diperbaiki").findByRole("button", { name: "Perbaiki" }));
    await screen.findByRole("dialog");
    expect(dialog().getByLabelText("Tesis")).toHaveValue("Beli dulu.");
    expect(dialog().getByRole("combobox", { name: /^Transaksi/ })).toHaveAccessibleDescription("Transaksi ini tidak ditemukan.");
    await user.click(dialog().getByRole("button", { name: "Simpan ke jurnal" }));
    expect(await screen.findByText("Tersimpan di jurnal")).toBeVisible();
    expect(state.entries).toMatchObject([{ thesis: "Beli dulu." }]);
  });
});

import "fake-indexeddb/auto";
import type { JournalEntry, SyncConflict, SyncConflictPreview, WriteJournalEntry } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { reportNoAnswer } from "@/lib/offline/connection";
import { fieldsOfEntry, fieldsOfTransaction } from "@/lib/offline/fields";
import { conflictKeys } from "@/lib/queries/sync-keys";
import { expectNoAxeViolations } from "@/test/axe";
import { conflictHandlers } from "@/test/conflict-handlers";
import { deposit, moneyMarketFund, subscription } from "@/test/fixtures";
import { makeEntry } from "@/test/journal-handlers";
import { invalid, problem } from "@/test/problems";
import { depositOf, leaveChange, prepareDevice, thoughtOf } from "@/test/queue";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { ConflictPage } from "./conflict-page";
import { Sync } from "./sync";

type TransactionConflict = Extract<SyncConflict, { entity: "transaction" }>;
type EntryConflict = Extract<SyncConflict, { entity: "journal_entry" }>;
const requests = recordRequests();
beforeEach(prepareDevice);
afterEach(() => { act(() => { toast.dismiss(); }); });

const before = fieldsOfTransaction(subscription);
const onServer = { ...subscription, version: 2, grossAmount: "210000.00", notes: "Dari HP" };
const transactionConflict = (overrides: Partial<TransactionConflict> = {}): TransactionConflict => ({
  id: crypto.randomUUID(), entityId: subscription.id, createdAt: "2026-12-24T03:00:00.000Z", entity: "transaction",
  device: { ...before, grossAmount: "250000" }, base: before, server: onServer, ...overrides,
});

/** Without units, so that any amount is right. */
const depositConflict = (): TransactionConflict => transactionConflict({ entityId: deposit.id, base: depositOf("500000"), device: depositOf("250000"), server: { ...deposit, version: 2, grossAmount: "210000.00" } });

const written = makeEntry({ thesis: "Bunga turun.", expectation: "Naik 5%." });
const base = fieldsOfEntry(written);
const entryConflict = (device: Partial<WriteJournalEntry> | null, changed: Partial<JournalEntry> | null, overrides: Partial<EntryConflict> = {}): EntryConflict => ({
  id: crypto.randomUUID(), entityId: written.id, createdAt: "2026-12-24T03:00:00.000Z", entity: "journal_entry",
  device: device && { ...base, ...device }, base: device && base, server: changed && { ...written, version: 2, ...changed }, ...overrides,
});

async function open(conflict: SyncConflict, { others = [], preview, refusePreview }: { others?: SyncConflict[]; preview?: SyncConflictPreview; refusePreview?: string } = {}) {
  const { handlers, state } = conflictHandlers([conflict, ...others], preview);
  server.use(...handlers);
  if (refusePreview) server.use(http.post("*/v1/sync/conflicts/:id/preview", ({ request }) => problem(request, 409, "PORTFOLIO_CONFLICT", refusePreview)));
  const view = renderPage(<><ConflictPage id={conflict.id} /><Toaster /></>);
  await screen.findByRole("heading", { level: 1 });
  /** As if somebody changed something elsewhere, and this page noticed. */
  const elsewhere = async (change: () => void) => { change(); await act(() => view.queryClient.invalidateQueries({ queryKey: conflictKeys.all })); };
  return { user: userEvent.setup(), state, elsewhere, ...view };
}
const versions = () => screen.getByRole("table", { name: "Perbandingan versi" });
const row = (field: string) => within(versions()).getByRole("row", { name: new RegExp(`^${field}`) });
const choose = (name: string | RegExp) => screen.getByRole("radio", { name });
const question = (name: string) => within(screen.getByRole("radiogroup", { name }));
const settled = async () => {
  expect(await screen.findByText("Konflik selesai")).toBeVisible();
  await waitFor(() => expect(window.location.pathname).toBe("/sync"));
};

describe("a transaction that was changed in two places", () => {
  it("shows every version of each field, and marks what differs", async () => {
    await open(transactionConflict());
    expect(within(versions()).getAllByRole("columnheader").map((column) => column.textContent)).toEqual(["Isian", "Versi perangkat", "Versi server", "Semula"]);
    expect(row("Nominal")).toHaveTextContent(/Berbeda.*250\.000.*Diubah di sini.*210\.000.*Diubah di sini.*200\.000/);
    // Only the server has it, so that is where it was changed.
    expect(row("Catatan")).toHaveTextContent(/Berbeda.*KosongVersi server.*Dari HPDiubah di sini.*Kosong/);
    expect(within(versions()).queryByRole("row", { name: /^Jenis/ })).toBeNull();
    const same = screen.getByRole("table", { name: "Isian yang sama", hidden: true });
    expect(within(same).getByRole("row", { name: /^Instrumen/, hidden: true })).toHaveTextContent(moneyMarketFund.name);
    await expectNoAxeViolations(document.body);
  });

  it("says what the version of the device would do to the portfolio", async () => {
    const conflict = transactionConflict();
    await open(conflict, { preview: { cashBefore: "300000", cashAfter: "260000", holdings: [{ instrument: moneyMarketFund, quantityBefore: "131.2804", quantityAfter: "131.2804", costBasisBefore: "210000", costBasisAfter: "250000" }] } });
    const impact = within(await screen.findByRole("table", { name: "Dampak versi perangkat" }));
    expect(impact.getByRole("row", { name: /^Kas/ })).toHaveTextContent(/300\.000.*260\.000/);
    expect(impact.getByRole("row", { name: new RegExp(`^Modal ${moneyMarketFund.name}`) })).toHaveTextContent(/210\.000.*250\.000/);
    expect(impact.queryByRole("row", { name: new RegExp(`^${moneyMarketFund.name}`) })).toBeNull();
  });

  it("says so when it makes no difference to the portfolio", async () => {
    await open(transactionConflict());
    expect(await screen.findByText(/tetap sama, versi mana pun/)).toBeVisible();
  });

  it("says why the effect cannot be calculated, and still lets the user choose", async () => {
    const { user } = await open(transactionConflict(), { refusePreview: "Unit yang dijual belum ada." });
    const failure = await screen.findByRole("alert");
    expect(failure).toHaveTextContent(/Dampak versi perangkat tidak bisa dihitung\. Unit yang dijual belum ada\./);
    expect(within(failure).getByRole("button", { name: "Coba lagi" })).toBeEnabled();
    await user.click(choose(/^Versi server/));
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    await settled();
  });

  it.each(["device", "server"] as const)("is settled with the version of the %s", async (side) => {
    const conflict = transactionConflict();
    const { user, state } = await open(conflict, { others: [entryConflict({ thesis: "Satu." }, { thesis: "Dua." })] });
    expect(screen.getByText("1 konflik lain menunggu setelah ini.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Pilih salah satu dulu.");
    expect(state.chosen).toEqual([]);
    await user.click(choose(side === "device" ? /^Versi perangkat/ : /^Versi server/));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toEqual([{ id: conflict.id, choice: side, serverVersion: 2 }]);
    // Once it is settled there is nothing to calculate any more.
    expect(requests.sent.filter(({ path }) => path.endsWith("/preview"))).toHaveLength(1);
  });

  it("can be written down by hand when neither version is right", async () => {
    const conflict = depositConflict();
    const { user, state } = await open(conflict);
    await user.click(screen.getByRole("button", { name: "Ubah manual" }));
    expect(dialog().getByRole("heading", { name: "Tulis versi yang benar" })).toBeVisible();
    const amount = dialog().getByLabelText(/^Nominal/);
    expect(amount).toHaveValue("250.000");
    await user.clear(amount);
    await user.type(amount, "230000");
    await user.click(dialog().getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toMatchObject([{ id: conflict.id, choice: "custom", serverVersion: 2, data: { type: "cash_deposit", grossAmount: "230000" } }]);
    expect(requests.changes).toHaveLength(0);
  });
});

describe("a transaction that was cancelled on one side", () => {
  it("can still be cancelled when it was cancelled on the device", async () => {
    const { user, state } = await open(transactionConflict({ device: null, base: null }));
    expect(screen.getByText(/dibatalkan di perangkat, tetapi isinya juga diubah dari tempat lain/)).toBeVisible();
    // With one version there is nothing to compare.
    expect(within(versions()).queryByText("Berbeda")).toBeNull();
    expect(within(versions()).queryByRole("columnheader", { name: "Versi perangkat" })).toBeNull();
    expect(choose(/^Versi perangkat/)).toHaveAccessibleName(/Batalkan transaksinya/);
    await expectNoAxeViolations(document.body);
    await user.click(choose(/^Versi perangkat/));
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "device", serverVersion: 2 }]);
  });

  it("can be recorded again when it was cancelled on the server", async () => {
    const { user, state } = await open(transactionConflict({ server: null }));
    expect(screen.getByText(/sudah dibatalkan dari tempat lain/)).toBeVisible();
    expect(choose(/^Versi perangkat/)).toHaveAccessibleName(/Dicatat lagi sebagai transaksi baru/);
    expect(choose(/^Versi server/)).toHaveAccessibleName(/Biarkan transaksinya dibatalkan/);
    await user.click(choose(/^Versi perangkat/));
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "device", serverVersion: null }]);
  });
});

describe("a journal entry that was changed in two places", () => {
  it("asks only about what both sides changed, and says what goes together by itself", async () => {
    const { user, state } = await open(entryConflict({ thesis: "Bunga naik.", emotion: "calm" }, { thesis: "Bunga tetap.", aiAllowed: true }));
    const combined = within(screen.getByRole("region", { name: "Digabung otomatis" }));
    expect(combined.getByText("Perasaanmu, dari perangkat").nextSibling).toHaveTextContent("Tenang");
    expect(combined.getByText("Izin AI, dari server").nextSibling).toHaveTextContent("AI boleh membaca entri ini");
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    await expectNoAxeViolations(document.body);

    await user.click(screen.getByRole("button", { name: "Simpan pilihan" }));
    expect(await question("Tesis mana yang dipakai?").findByRole("radio", { name: /^Versi perangkat/ })).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Pilih salah satu dulu.");
    await user.click(question("Tesis mana yang dipakai?").getByRole("radio", { name: /^Versi perangkat/ }));
    await user.click(screen.getByRole("button", { name: "Simpan pilihan" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "custom", serverVersion: 2, data: { ...base, thesis: "Bunga naik.", emotion: "calm", aiAllowed: true } }]);
  });

  it.each([["device", /^Versi perangkat/], ["server", /^Versi server/]] as const)("sends no text of its own when everything is taken from the %s", async (side, name) => {
    const { user, state } = await open(entryConflict({ thesis: "Bunga naik.", expectation: null }, { thesis: "Bunga tetap.", expectation: "Turun." }));
    // An empty field cannot be put together with a text.
    expect(question("Ekspektasi mana yang dipakai?").queryByRole("radio", { name: /^Simpan keduanya/ })).toBeNull();
    for (const field of ["Tesis", "Ekspektasi"]) await user.click(question(`${field} mana yang dipakai?`).getByRole("radio", { name }));
    await user.click(screen.getByRole("button", { name: "Simpan pilihan" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: side, serverVersion: 2 }]);
  });

  it("can keep both texts, as long as they fit", async () => {
    const { user, state } = await open(entryConflict({ thesis: "Bunga naik." }, { thesis: "Bunga tetap." }));
    await user.click(choose(/^Simpan keduanya/));
    await user.click(screen.getByRole("button", { name: "Simpan pilihan" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "custom", data: { thesis: "Bunga tetap.\n\nBunga naik." } }]);
  });

  it("does not offer both texts when they are too long together", async () => {
    await open(entryConflict({ thesis: "a".repeat(3000) }, { thesis: "b".repeat(3000) }));
    expect(screen.queryByRole("radio", { name: /^Simpan keduanya/ })).toBeNull();
  });

  it("only has to be confirmed when nothing is in the way any more", async () => {
    const { user, state } = await open(entryConflict({ thesis: "Bunga naik." }, { emotion: "calm" }));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Simpan gabungannya" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "custom", data: { thesis: "Bunga naik.", emotion: "calm" } }]);
  });
});

describe("a journal entry that was deleted on one side", () => {
  it.each([
    ["deleted on the device", entryConflict(null, { thesis: "Bunga tetap." }), /Hapus entrinya/, 2],
    ["deleted on the server", entryConflict({ thesis: "Bunga naik." }, null), /Simpan lagi sebagai entri baru/, null],
  ])("is settled as a whole when it was %s", async (_name, conflict, meaning, serverVersion) => {
    const { user, state } = await open(conflict);
    expect(choose(/^Versi perangkat/)).toHaveAccessibleName(meaning);
    await user.click(choose(/^Versi perangkat/));
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "device", serverVersion }]);
  });
});

describe("two versions that became the same", () => {
  it.each([
    ["transaction with equal amounts", transactionConflict({ device: { ...before, grossAmount: "210000", notes: "Dari HP" } })],
    ["transaction that is cancelled on both sides", transactionConflict({ device: null, base: null, server: null })],
    ["journal entry with the same text", entryConflict({ thesis: "Bunga naik." }, { thesis: "Bunga naik." })],
    ["journal entry that is deleted on both sides", entryConflict(null, null)],
  ])("need no choice: a %s", async (_name, conflict) => {
    const { user, state } = await open(conflict);
    expect(screen.queryByRole("radio")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Selesai" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "server" }]);
  });
});

describe("while the page is open", () => {
  it("asks again when the version on the server changes once more", async () => {
    const conflict = transactionConflict();
    const { user, state, elsewhere } = await open(conflict);
    await user.click(choose(/^Versi perangkat/));
    await elsewhere(() => { state.open = [{ ...conflict, server: { ...onServer, version: 3, grossAmount: "220000.00" } }]; });
    expect(await screen.findByText(/Versi di server berubah sejak halaman ini dibuka/)).toBeVisible();
    expect(row("Nominal")).toHaveTextContent(/220\.000/);
    expect(choose(/^Versi perangkat/)).not.toBeChecked();
    await user.click(choose(/^Versi perangkat/));
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "device", serverVersion: 3 }]);
  });

  it("does not save over a version that the user has not seen, and keeps what was typed", async () => {
    const conflict = depositConflict();
    const { user, state } = await open(conflict);
    await user.click(screen.getByRole("button", { name: "Ubah manual" }));
    const amount = dialog().getByLabelText(/^Nominal/);
    await user.clear(amount);
    await user.type(amount, "230000");
    state.open = [{ ...conflict, server: { ...conflict.server!, version: 3 } }];
    await user.click(dialog().getByRole("button", { name: "Pakai versi ini" }));
    expect(await dialog().findByText(/Isianmu masih ada; simpan lagi untuk memakainya/)).toBeVisible();
    expect(state.chosen).toEqual([]);
    expect(dialog().getByLabelText(/^Nominal/)).toHaveValue("230.000");
    await user.click(dialog().getByRole("button", { name: "Pakai versi ini" }));
    await settled();
    expect(state.chosen).toMatchObject([{ choice: "custom", serverVersion: 3, data: { grossAmount: "230000" } }]);
  });

  it("counts a conflict that appears meanwhile, without touching the choice", async () => {
    const conflict = transactionConflict();
    const { user, state, elsewhere } = await open(conflict);
    await user.click(choose(/^Versi perangkat/));
    await elsewhere(() => { state.open = [conflict, entryConflict({ thesis: "Satu." }, { thesis: "Dua." })]; });
    expect(await screen.findByText("1 konflik lain menunggu setelah ini.")).toBeVisible();
    expect(choose(/^Versi perangkat/)).toBeChecked();
  });

  it("says so when it was settled on another device", async () => {
    const { state, elsewhere } = await open(transactionConflict());
    await elsewhere(() => { state.open = []; });
    expect(await screen.findByRole("heading", { level: 1, name: "Konflik ini sudah selesai" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Kembali ke Sinkronisasi" })).toHaveAttribute("href", "/sync");
  });

  it("explains what is wrong with a version that the server does not accept", async () => {
    const { user } = await open(transactionConflict());
    server.use(http.post("*/v1/sync/conflicts/:id/resolve", ({ request }) => invalid(request, [{ path: ["data", "goalId"], code: "custom", message: "Tujuan ini sudah diarsipkan." }])));
    await user.click(choose(/^Versi perangkat/));
    await user.click(screen.getByRole("button", { name: "Pakai versi ini" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tujuan ini sudah diarsipkan.");
    expect(choose(/^Versi perangkat/)).toBeChecked();
    expect(screen.getByRole("button", { name: "Pakai versi ini" })).toBeEnabled();
  });
});

describe("without an answer", () => {
  it("needs a connection", async () => {
    act(reportNoAnswer);
    renderPage(<ConflictPage id={crypto.randomUUID()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Memilih versi butuh koneksi" })).toBeVisible();
    expect(requests.sent).toEqual([]);
  });

  it("offers to load it again after an error", async () => {
    const conflict = transactionConflict();
    server.use(http.get("*/v1/sync/conflicts", () => new HttpResponse(null, { status: 500 })));
    renderPage(<ConflictPage id={conflict.id} />);
    const retry = await screen.findByRole("button", { name: "Coba lagi" });
    server.use(...conflictHandlers([conflict]).handlers);
    await userEvent.click(retry);
    expect(await screen.findByRole("heading", { level: 1, name: "Pilih versi transaksi" })).toBeVisible();
  });
});

describe("on the sync page", () => {
  const section = (name: string) => within(screen.getByRole("region", { name: new RegExp(`^${name} \\(\\d+\\)$`) }));

  it("leads to the choice, also for what another device left behind", async () => {
    const own = entryConflict({ thesis: "Bunga naik." }, { thesis: "Bunga tetap." });
    const other = transactionConflict();
    server.use(...conflictHandlers([own, other]).handlers);
    await leaveChange({ entity: "journal_entry", seen: written, data: thoughtOf("Bunga naik.") }, "conflict");
    renderPage(<Sync />);
    const link = (name: string) => within(section("Perlu kamu pilih").getByRole("listitem", { name })).findByRole("link", { name: "Pilih versi" });
    await waitFor(() => expect(section("Perlu kamu pilih").getAllByRole("listitem")).toHaveLength(2));
    expect(await link("Bunga naik.")).toHaveAttribute("href", `/sync/conflicts/${own.id}`);
    expect(await link(moneyMarketFund.name)).toHaveAttribute("href", `/sync/conflicts/${other.id}`);
    await expectNoAxeViolations(document.body);
    act(reportNoAnswer);
    await waitFor(() => expect(screen.queryByRole("link", { name: "Pilih versi" })).toBeNull());
    expect(screen.getByText(/Memilih versi butuh koneksi/)).toBeVisible();
  });

  it("does not keep other changes from being sent", async () => {
    server.use(...conflictHandlers([transactionConflict()]).handlers);
    await leaveChange({ entity: "transaction", seen: subscription, data: { ...before, grossAmount: "250000" } }, "conflict");
    const waiting = await leaveChange({ entity: "transaction", data: depositOf("1000") });
    const later = await leaveChange({ entity: "transaction", seen: deposit, data: depositOf("2000") });
    renderPage(<Sync />);
    await screen.findByRole("region", { name: /^Menunggu dikirim/ });
    await userEvent.click(screen.getByRole("button", { name: "Kirim sekarang" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /^Menunggu dikirim/ })).toBeNull());
    // Asked about again, because it may have been settled elsewhere.
    expect(requests.changes.map(({ entityId }) => entityId)).toEqual([subscription.id, waiting.entityId, later.entityId]);
    expect(section("Perlu kamu pilih").getAllByRole("listitem")).toHaveLength(1);
  });
});

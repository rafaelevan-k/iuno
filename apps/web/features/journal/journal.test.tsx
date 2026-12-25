import "fake-indexeddb/auto";
import type { JournalEntry, OutcomeReview } from "@iuno/contracts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { useSignOut } from "@/lib/auth/use-sign-out";
import { readDraft, writeDraft, type JournalValues } from "@/lib/journal-drafts";
import { isConnected, reportNoAnswer } from "@/lib/offline/connection";
import { claim, forgetEverything, keepDraftOf } from "@/lib/offline/store";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { emptySummary, moneyMarketFund, subscription } from "@/test/fixtures";
import { ledgerHandlers } from "@/test/handlers";
import { journalHandlers, makeEntry } from "@/test/journal-handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { problem } from "@/test/problems";
import { makeRecommendation, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { choose, dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { makeReview, reviewHandlers } from "@/test/review-handlers";
import { server } from "@/test/server";
import { batchHandler, failure, refuseBatch } from "@/test/sync-server";
import { Journal } from "./journal";
import { EMPTY } from "./journal-form-values";

vi.mock("@/lib/auth/leave", () => ({ leaveFor: vi.fn() }));

const requests = recordRequests();
const ACCOUNT = "8859f13a-4be4-4260-baae-d45f1b1ec37e";
const { id, assetClass, symbol, name } = moneyMarketFund;
const FUND = { id, assetClass, symbol, name };
const RECOMMENDATION = makeRecommendation({ action: "CONSIDER_BUY" });
const TRANSACTION = { id: subscription.id, type: subscription.type, grossAmount: subscription.grossAmount, occurredAt: subscription.occurredAt };
const LINKED = { id: RECOMMENDATION.id, action: RECOMMENDATION.action, summary: RECOMMENDATION.summary, createdAt: RECOMMENDATION.createdAt };

const onShowReviews = vi.fn();

beforeEach(async () => {
  await forgetEverything();
  onShowReviews.mockClear();
});
afterEach(() => {
  act(() => { toast.dismiss(); }); // They outlive the page.
  vi.restoreAllMocks();
});

function SignOut() {
  const { leave } = useSignOut();
  return <button type="button" onClick={() => void leave()}>Keluar</button>;
}

async function open(entries: JournalEntry[] = [], { address = "/behavior", reviews = [], ...onboarding }: { address?: string; reviews?: OutcomeReview[] } & Pick<NonNullable<Parameters<typeof onboardingHandlers>[0]>, "consents" | "consentsFor"> = {}) {
  window.history.replaceState(null, "", address);
  const journal = journalHandlers(entries, [{ instrument: FUND, transaction: TRANSACTION, recommendation: LINKED }]);
  server.use(
    ...journal.handlers,
    ...reviewHandlers(reviews).handlers,
    ...authHandlers({ signedIn: true }).handlers,
    ...onboardingHandlers(onboarding).handlers,
    ...recommendationHandlers({ recommendations: [RECOMMENDATION] }).handlers,
    ...ledgerHandlers({ summary: emptySummary, transactions: [subscription], instruments: [moneyMarketFund] }),
  );
  const view = renderPage(<><Journal onShowReviews={onShowReviews} /><SignOut /><Toaster /></>);
  await claim(ACCOUNT);
  // A dialog that is open already hides the page behind it.
  await waitFor(() => expect(screen.getByRole("button", { name: /^(Tulis jurnal|Lanjutkan draf)$/, hidden: true })).toBeEnabled());
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user: userEvent.setup(), ...journal, ...view };
}

type Opened = Awaited<ReturnType<typeof open>>;

function entriesOnScreen() {
  const list = screen.queryByRole("list", { name: "Entri jurnal" });
  return list === null ? [] : within(list).getAllByRole("button").map((button) => button.textContent);
}
const write = async (user: UserEvent, name = "Tulis jurnal") => {
  await user.click(await screen.findByRole("button", { name }));
  await screen.findByRole("dialog", { name: "Tulis jurnal" });
  return dialog();
};
const save = (user: UserEvent, name = "Simpan ke jurnal") => user.click(screen.getByRole("button", { name }));
const edit = async (user: UserEvent, thesis: string) => {
  await user.click(screen.getByRole("button", { name: thesis }));
  await user.click(dialog().getByRole("button", { name: "Ubah" }));
  await screen.findByRole("dialog", { name: "Ubah jurnal" });
  return dialog();
};
/** Written on this device before the page was opened. */
async function leaveDraft(entryId: string | null, values: Partial<JournalValues>, version: number | null = null) {
  await claim(ACCOUNT);
  expect(await writeDraft({ accountId: ACCOUNT, entryId }, draftOf(values, version))).toBe(true);
}
const draftFor = (entryId: string | null) => readDraft({ accountId: ACCOUNT, entryId });
const thesis = () => screen.getByLabelText<HTMLTextAreaElement>("Tesis");
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const permission = () => screen.getByRole("checkbox", { name: "Izinkan AI membaca entri ini" });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const draftOf = (values: Partial<JournalValues>, version: number | null = null) => ({ version, values: { ...EMPTY, ...values } });

describe("writing", () => {
  it("saves everything that was filled in, and nothing that was not", async () => {
    const { user, state } = await open();
    expect(screen.getByRole("heading", { name: "Jurnalmu masih kosong" })).toBeVisible();
    await write(user);
    await expectNoAxeViolations(document.body);
    await save(user);
    expect(thesis()).toHaveFocus();
    expect(thesis()).toHaveAccessibleDescription(/minimal 3 huruf/);
    type(thesis(), "  Dana darurat lebih penting.  ");
    await save(user);
    await closed();
    expect(requests.sent).toHaveLength(1);
    expect(requests.changes[0]).toMatchObject({
      entity: "journal_entry", operation: "create",
      data: { thesis: "Dana darurat lebih penting.", expectation: null, emotion: null, reviewOn: null, instrumentId: null, transactionId: null, recommendationId: null, aiAllowed: false },
    });
    expect(state.entries).toHaveLength(1);
    expect(entriesOnScreen()).toEqual(["Dana darurat lebih penting."]);
    expect(await screen.findByText("Tersimpan di jurnal")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Tulis jurnal" })).toHaveFocus();
  });

  it("links an instrument, a transaction, and a recommendation", async () => {
    const { user } = await open();
    await write(user);
    type(thesis(), "Mulai dari dana kas.");
    type(screen.getByLabelText(/^Ekspektasi/), "Naik pelan.");
    type(screen.getByLabelText(/^Tinjau lagi pada/), shiftDate(30));
    await choose(user, /^Perasaanmu/, "Tenang");
    // The transaction says which instrument it is about.
    await choose(user, /^Transaksi/, new RegExp(name));
    expect(dialog().getByText(name)).toBeVisible();
    await choose(user, /^Rekomendasi/, /Pertimbangkan/);
    await save(user);
    await closed();
    expect(requests.changes[0]).toHaveProperty("data", {
      thesis: "Mulai dari dana kas.", expectation: "Naik pelan.", emotion: "calm", reviewOn: shiftDate(30),
      instrumentId: FUND.id, transactionId: subscription.id, recommendationId: RECOMMENDATION.id, aiAllowed: false,
    });
    await user.click(screen.getByRole("button", { name: "Mulai dari dana kas." }));
    expect(dialog().getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("href", `/explore/${FUND.id}`);
    expect(dialog().getByRole("link", { name: /^Rekomendasi/ })).toHaveAttribute("href", `/recommendations/${RECOMMENDATION.id}`);
    expect(dialog().getByText(/Subscription reksa dana/)).toBeVisible();
  });

  it("lists instruments once something is typed, and lets go of one", async () => {
    const { user } = await open();
    await write(user);
    const search = screen.getByRole("combobox", { name: /^Instrumen/ });
    await user.click(search);
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("option")).toBeNull();
    await user.keyboard("test money{Enter}");
    expect(dialog().getByText(name)).toBeVisible();
    type(thesis(), "Coba dulu.");
    await user.click(screen.getByRole("button", { name: "Lepas instrumen" }));
    await save(user);
    await closed();
    expect(requests.sent).toHaveLength(1);
    expect(requests.changes[0]).toMatchObject({ data: { instrumentId: null } });
  });

  it("only takes a review date that is still to come", async () => {
    const { user } = await open();
    await write(user);
    type(thesis(), "Coba dulu.");
    type(screen.getByLabelText(/^Tinjau lagi pada/), shiftDate(-1));
    await save(user);
    expect(screen.getByLabelText(/^Tinjau lagi pada/)).toHaveAccessibleDescription("Pilih hari ini atau sesudahnya.");
    expect(requests.sent).toHaveLength(0);
    type(screen.getByLabelText(/^Tinjau lagi pada/), shiftDate(0));
    await save(user);
    await closed();
    expect(requests.sent).toHaveLength(1);
  });

  it("keeps a review date that passed when something else is changed", async () => {
    const { user, state } = await open([makeEntry({ thesis: "Lama.", reviewOn: "2026-01-05" })]);
    await edit(user, "Lama.");
    type(thesis(), "Lama, tapi masih benar.");
    await save(user, "Simpan perubahan");
    await closed();
    expect(state.entries[0]).toMatchObject({ thesis: "Lama, tapi masih benar.", reviewOn: "2026-01-05", version: 2 });
  });

  it("puts what the API rejects next to its field", async () => {
    const { user } = await open();
    server.use(batchHandler(({ id }) => failure(id, "VALIDATION_ERROR", "", { issues: [{ path: ["data", "transactionId"], code: "custom", message: "Transaksi ini tidak ditemukan." }] })));
    await write(user);
    type(thesis(), "Coba dulu.");
    await save(user);
    await waitFor(() => expect(screen.getByRole("combobox", { name: /^Transaksi/ })).toHaveAccessibleDescription("Transaksi ini tidak ditemukan."));
    expect(screen.getByRole("combobox", { name: /^Transaksi/ })).toHaveFocus();
  });

  it("is kept on this device while the server cannot be reached, and can still be changed", async () => {
    const { user, handlers } = await open();
    server.use(refuseBatch(() => HttpResponse.error()));
    await write(user);
    type(thesis(), "Coba dulu.");
    await save(user);
    await closed();
    expect(await screen.findByText("Tersimpan di perangkat ini")).toBeVisible();
    expect(await draftFor(null)).toBeNull();
    const waiting = within(await screen.findByRole("region", { name: /^Belum terkirim/ }));
    expect(waiting.getByRole("listitem", { name: "Coba dulu." })).toHaveTextContent(/Jurnal baru.*Belum terkirim/);
    await expectNoAxeViolations(document.body);

    await user.click(waiting.getByRole("button", { name: "Ubah" }));
    await screen.findByRole("dialog", { name: "Ubah jurnal" });
    expect(thesis()).toHaveValue("Coba dulu.");
    type(thesis(), "Sudah kupikirkan.");
    server.use(...handlers);
    await save(user);
    await closed();
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Sudah kupikirkan."]));
    // The server may have had the first one, so the second one builds on it.
    expect(requests.changes.slice(1)).toMatchObject([{ operation: "create", data: { thesis: "Coba dulu." } }, { operation: "update", base: { operationId: requests.changes[0]!.id } }]);
    expect(screen.queryByRole("region", { name: /^Belum terkirim/ })).toBeNull();
  });
});

describe("the draft", () => {
  it("comes back after the tab was closed", async () => {
    const first = await open();
    await write(first.user);
    type(thesis(), "Belum selesai menul");
    await choose(first.user, /^Perasaanmu/, "Ragu");
    first.unmount();

    const { user } = await open();
    await write(user, "Lanjutkan draf");
    expect(thesis()).toHaveValue("Belum selesai menul");
    expect(screen.getByRole("combobox", { name: /^Perasaanmu/ })).toHaveTextContent("Ragu");
    expect(within(screen.getByRole("region", { name: "Draf" })).getByText(/dipulihkan/)).toBeVisible();
    await save(user);
    await closed();
    expect(requests.changes.at(-1)).toMatchObject({ data: { thesis: "Belum selesai menul", emotion: "unsure" } });
    expect(await screen.findByRole("button", { name: "Tulis jurnal" })).toBeVisible();
    expect(await draftFor(null)).toBeNull();
  });

  it("says that it is kept when the form is closed", async () => {
    const { user } = await open();
    await write(user);
    type(thesis(), "Nanti lagi.");
    await user.keyboard("{Escape}");
    await closed();
    expect(await screen.findByText("Draf tersimpan di perangkat ini")).toBeVisible();
    expect(screen.getByRole("button", { name: "Lanjutkan draf" })).toHaveFocus();
  });

  it("is gone after throwing it away, which needs a second click", async () => {
    await leaveDraft(null, { thesis: "Tidak jadi." });
    const { user } = await open();
    await write(user, "Lanjutkan draf");
    await user.click(screen.getByRole("button", { name: "Buang draf" }));
    expect(thesis()).toHaveValue("Tidak jadi.");
    await user.click(screen.getByRole("button", { name: "Ya, buang tulisan ini" }));
    expect(thesis()).toHaveValue("");
    expect(thesis()).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Draf" })).toBeNull();
    expect(await draftFor(null)).toBeNull();
  });

  it("belongs to one entry", async () => {
    await leaveDraft(null, { thesis: "Entri baru." });
    const { user } = await open([makeEntry({ thesis: "Sudah tersimpan." })]);
    await edit(user, "Sudah tersimpan.");
    expect(thesis()).toHaveValue("Sudah tersimpan.");
    expect(screen.queryByRole("region", { name: "Draf" })).toBeNull();
    await user.keyboard("{Escape}");
    await closed();
    await write(user, "Lanjutkan draf");
    expect(thesis()).toHaveValue("Entri baru.");
  });

  it("disappears once the text is as it was saved", async () => {
    const entry = makeEntry({ thesis: "Sudah tersimpan." });
    const { user } = await open([entry]);
    await edit(user, "Sudah tersimpan.");
    type(thesis(), "Sudah tersimpan. Tambahan");
    expect(await draftFor(entry.id)).toMatchObject({ version: 1, values: { thesis: "Sudah tersimpan. Tambahan" } });
    type(thesis(), "Sudah tersimpan.");
    expect(await draftFor(entry.id)).toBeNull();
    await save(user, "Simpan perubahan");
    await closed();
    expect(requests.sent).toHaveLength(0);
  });

  it("warns when the entry changed since, and keeps warning until something is written", async () => {
    const entry = makeEntry({ thesis: "Versi baru.", version: 3 });
    await leaveDraft(entry.id, { thesis: "Draf dari versi lama." }, 2);
    const before = await draftFor(entry.id);
    const { user } = await open([entry]);
    await edit(user, "Versi baru.");
    expect(within(screen.getByRole("region", { name: "Draf" })).getByText(/sudah berubah sejak draf itu ditulis/)).toBeVisible();
    await user.keyboard("{Escape}");
    await closed();
    expect(before).toMatchObject({ version: 2 });
    expect(await draftFor(entry.id)).toEqual(before);
  });

  it("is removed when the user signs out, and stays when that fails", async () => {
    await leaveDraft(null, { thesis: "Pribadi." });
    const { user } = await open();
    server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error(), { once: true }));
    await user.click(screen.getByRole("button", { name: "Keluar" }));
    await waitFor(() => expect(requests.sent).toHaveLength(1));
    expect(await draftFor(null)).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Keluar" }));
    await waitFor(async () => expect(await draftFor(null)).toBeNull());
    expect(await screen.findByRole("button", { name: "Tulis jurnal" })).toBeVisible();
  });

  it("says so when the browser does not keep it, and still saves the entry", async () => {
    const { user, state } = await open();
    for (const write of ["put", "add"] as const) vi.spyOn(IDBObjectStore.prototype, write).mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    await write(user);
    expect(dialog().getByText(/Draf tersimpan terenkripsi di perangkat ini/)).toBeVisible();
    type(thesis(), "Tanpa draf.");
    expect(await dialog().findByText(/tidak bisa menyimpan draf/)).toBeVisible();
    await save(user);
    await closed();
    expect(state.entries).toHaveLength(1);
  });

  it("ignores what it cannot read", async () => {
    await claim(ACCOUNT);
    await keepDraftOf(ACCOUNT, "new", { values: 1 });
    const { user } = await open();
    await write(user, "Lanjutkan draf");
    expect(thesis()).toHaveValue("");
  });
});

describe("the permission for AI", () => {
  it("is off for every new entry, and says what it does", async () => {
    const { user, state } = await open([], { consents: ["privacy_notice", "ai_processing", "ai_journal_processing"] });
    for (const round of ["Pertama.", "Kedua."]) {
      await write(user);
      expect(permission()).not.toBeChecked();
      await waitFor(() => expect(permission()).toHaveAccessibleDescription(/dikirim ke penyedia AI \(Contoh AI\)/));
      expect(permission()).not.toHaveAccessibleDescription(/belum menyetujui/);
      type(thesis(), round);
      await user.click(permission());
      await save(user);
      await closed();
    }
    expect(state.entries.map(({ aiAllowed }) => aiAllowed)).toEqual([true, true]);
  });

  it("never comes back on from a draft of a new entry", async () => {
    const first = await open();
    await write(first.user);
    type(thesis(), "Boleh dibaca.");
    await first.user.click(permission());
    first.unmount();
    const { user } = await open();
    await write(user, "Lanjutkan draf");
    expect(permission()).not.toBeChecked();
    await save(user);
    await closed();
    expect(requests.changes.at(-1)).toMatchObject({ data: { thesis: "Boleh dibaca.", aiAllowed: false } });
  });

  it("follows the saved entry when a draft of it is restored", async () => {
    const off = makeEntry({ thesis: "Tidak boleh.", aiAllowed: false });
    const on = makeEntry({ thesis: "Boleh.", aiAllowed: true });
    await leaveDraft(off.id, { thesis: "Draf satu.", aiAllowed: true }, 1);
    await leaveDraft(on.id, { thesis: "Draf dua.", aiAllowed: true }, 1);
    const { user } = await open([off, on]);
    await edit(user, "Tidak boleh.");
    expect(permission()).not.toBeChecked();
    await user.keyboard("{Escape}");
    await closed();
    await edit(user, "Boleh.");
    expect(permission()).toBeChecked();
  });

  it.each([
    ["without the general consent", { consents: ["privacy_notice"] as const }],
    ["when that consent was given for another provider", { consents: ["privacy_notice", "ai_processing", "ai_journal_processing"] as const, consentsFor: "yang-lama" }],
  ])("says that it has no effect %s", async (_when, { consents, ...rest }) => {
    const { user } = await open([], { consents: [...consents], ...rest });
    await write(user);
    await waitFor(() => expect(permission()).toHaveAccessibleDescription(/belum menyetujui pemrosesan jurnal oleh AI/));
  });

  it("shows which entries AI may read", async () => {
    const { user } = await open([makeEntry({ thesis: "Boleh.", aiAllowed: true }), makeEntry({ thesis: "Tidak." })]);
    expect(screen.getAllByText("Boleh dibaca AI")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Tidak." }));
    expect(dialog().getByText("AI tidak boleh membaca entri ini.")).toBeVisible();
  });
});

describe("a change from somewhere else", () => {
  it.each([
    ["was changed", (entry: JournalEntry, { change }: Opened) => change({ ...entry, version: 2, thesis: "Dari ponsel." }), "Dari ponsel."],
    ["was removed", (entry: JournalEntry, { state }: Opened) => { state.removed.add(entry.id); }, null],
  ])("leaves the choice to the user when the entry %s", async (_case, happen, onScreen) => {
    const entry = makeEntry({ thesis: "Awal." });
    const view = await open([entry]);
    await edit(view.user, "Awal.");
    type(thesis(), "Tulisanku.");
    happen(entry, view);
    await save(view.user, "Simpan perubahan");
    await closed();
    expect(await screen.findByText("Perlu kamu pilih", { selector: "[data-title]" })).toBeVisible();
    const waiting = within(await screen.findByRole("region", { name: /^Belum terkirim/ }));
    expect(waiting.getByRole("listitem", { name: "Tulisanku." })).toHaveTextContent(/juga diubah dari tempat lain/);
    expect(waiting.queryByRole("button")).toBeNull();

    if (onScreen === null) return;
    await waitFor(() => expect(entriesOnScreen()).toEqual([onScreen]));
    await view.user.click(screen.getByRole("button", { name: onScreen }));
    expect(dialog().getByRole("status")).toHaveTextContent(/sampai kamu memilih/);
    expect(dialog().queryByRole("button", { name: "Ubah" })).toBeNull();
    expect(dialog().queryByRole("button", { name: "Hapus" })).toBeNull();
  });
});

describe("removing", () => {
  it("can be undone", async () => {
    const { user, state } = await open([makeEntry({ thesis: "Hapus aku." }), makeEntry({ thesis: "Tetap." })]);
    await user.click(screen.getByRole("button", { name: "Hapus aku." }));
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    await closed();
    expect(entriesOnScreen()).toEqual(["Tetap."]);
    expect(state.removed.size).toBe(1);
    expect(screen.getByRole("heading", { name: "Semua entri" })).toHaveFocus();
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    expect(await screen.findByText("Jurnal dikembalikan")).toBeVisible();
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Hapus aku.", "Tetap."]));
    expect(requests.sent.map(({ method, path }) => `${method} ${path.split("/").at(-1)}`).at(-1)).toBe("POST restore");
  });

  it("can be tried again when bringing it back fails", async () => {
    const { user } = await open([makeEntry({ thesis: "Hapus aku." })]);
    await user.click(screen.getByRole("button", { name: "Hapus aku." }));
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    await closed();
    server.use(http.post("*/v1/journal/:id/restore", () => HttpResponse.error(), { once: true }));
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await user.click(await screen.findByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Hapus aku."]));
    const [lost, again] = requests.sent.slice(-2);
    expect(again!.key).toBe(lost!.key);
  });

  it("leaves the entry when the server refuses", async () => {
    const { user } = await open([makeEntry({ thesis: "Hapus aku." })]);
    server.use(batchHandler(({ id }) => failure(id, "PORTFOLIO_CONFLICT", "Belum bisa.")));
    await user.click(screen.getByRole("button", { name: "Hapus aku." }));
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    expect(await screen.findByText("Jurnal belum dihapus")).toBeVisible();
    expect(dialog().getByText("Hapus aku.")).toBeVisible();
    expect(screen.queryByRole("region", { name: /^Belum terkirim/, hidden: true })).toBeNull();
  });

  it("waits on this device without a connection, and undoing it takes it back", async () => {
    const { user, state } = await open([makeEntry({ thesis: "Hapus aku." })]);
    act(() => reportNoAnswer());
    await user.click(screen.getByRole("button", { name: "Hapus aku." }));
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    await closed();
    // The server still has it, so it stays on screen with what is going to happen.
    expect(screen.getByRole("button", { name: "Hapus aku." }).closest("li")).toHaveTextContent("Penghapusan jurnal belum terkirim");
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    expect(await screen.findByText("Jurnal dikembalikan")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("region", { name: /^Belum terkirim/ })).toBeNull());
    expect(requests.sent).toEqual([]);
    expect(state.removed.size).toBe(0);
  });

  it("brings back a change that was waiting together with the entry", async () => {
    const { user } = await open([makeEntry({ thesis: "Awal." })]);
    await edit(user, "Awal.");
    type(thesis(), "Kuubah.");
    // Whatever is still being loaded says that Iuno can be reached.
    await waitFor(async () => { act(reportNoAnswer); await new Promise((resolve) => setTimeout(resolve, 50)); expect(isConnected()).toBe(false); });
    await save(user, "Simpan perubahan");
    await closed();
    await user.click(await screen.findByRole("button", { name: "Awal." }));
    expect(dialog().getByRole("status")).toHaveTextContent(/perubahan yang belum terkirim/);
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    await closed();
    await screen.findByText(/^Penghapusan jurnal, ditulis/);
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(screen.getByRole("listitem", { name: "Kuubah." })).toHaveTextContent(/Perubahan jurnal/));
    expect(requests.sent).toEqual([]);
  });

  it("is not brought back before the server certainly removed it", async () => {
    const { user, state, handlers } = await open([makeEntry({ thesis: "Hapus aku." })]);
    server.use(refuseBatch(() => HttpResponse.error()));
    await user.click(screen.getByRole("button", { name: "Hapus aku." }));
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    await closed();
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    expect(await screen.findByText("Jurnal belum dikembalikan")).toBeVisible();
    expect(requests.sent.some(({ path }) => path.endsWith("/restore"))).toBe(false);
    server.use(...handlers);
    await user.click(await screen.findByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByText("Jurnal dikembalikan")).toBeVisible();
    expect(requests.changes.at(-1)).toMatchObject({ operation: "delete" });
    expect(state.removed.size).toBe(0);
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Hapus aku."]));
  });
});

describe("an entry that another page links to", () => {
  const old = makeEntry({ thesis: "Sudah lama." });
  /** Too many to have the old one in the first page. */
  const ENTRIES = [...Array.from({ length: 20 }, (_unused, index) => makeEntry({ thesis: `Entri ${index + 1}` })), old];
  const address = `/behavior?tab=journal&entry=${old.id}`;

  it("opens, also when it is not in the list, and leaves the address when it is closed", async () => {
    const { user } = await open(ENTRIES, { address });
    await waitFor(() => expect(dialog().getByText("Sudah lama.")).toBeVisible());
    expect(entriesOnScreen()).not.toContain("Sudah lama.");
    await user.keyboard("{Escape}");
    await closed();
    expect(window.location.search).toBe("?tab=journal");
    // The next one that is opened is another one.
    await user.click(screen.getByRole("button", { name: "Entri 1" }));
    expect(dialog().getByText("Entri 1")).toBeVisible();
    await user.keyboard("{Escape}");
    await closed();
  });

  it("can be changed", async () => {
    const { user, state } = await open(ENTRIES, { address });
    await waitFor(() => expect(dialog().getByText("Sudah lama.")).toBeVisible());
    await user.click(dialog().getByRole("button", { name: "Ubah" }));
    type(thesis(), "Masih benar.");
    await save(user, "Simpan perubahan");
    await closed();
    expect(state.entries.at(-1)).toMatchObject({ id: old.id, thesis: "Masih benar.", version: 2 });
    expect(window.location.search).toBe("?tab=journal");
  });

  it("can be removed", async () => {
    const { user, state } = await open(ENTRIES, { address });
    await waitFor(() => expect(dialog().getByText("Sudah lama.")).toBeVisible());
    await user.click(dialog().getByRole("button", { name: "Hapus" }));
    await closed();
    expect(state.removed).toEqual(new Set([old.id]));
    expect(screen.queryByText(/tidak ditemukan/)).toBeNull();
  });

  it("may be gone, which it says", async () => {
    await open([], { address });
    expect(await screen.findByText("Entri yang kamu buka tidak ditemukan. Mungkin sudah dihapus.")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is only looked for when the address can be one", async () => {
    await open([], { address: "/behavior?entry=apa-saja" });
    expect(requests.loaded.filter((path) => path.startsWith("/api/v1/journal/"))).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the list", () => {
  const ENTRIES = [
    makeEntry({ thesis: "Beli dana kas.", emotion: "calm", instrument: FUND, reviewOn: shiftDate(0) }),
    makeEntry({ thesis: "Takut ketinggalan.", emotion: "missing_out", reviewOn: shiftDate(-4) }),
    makeEntry({ thesis: "Tunggu gajian.", expectation: "Bonus turun.", reviewOn: shiftDate(1) }),
  ];

  it("searches, and filters by feeling and instrument, in the address", async () => {
    const { user, container } = await open(ENTRIES);
    expect(entriesOnScreen()).toHaveLength(3);
    await expectNoAxeViolations(container);
    type(screen.getByRole("searchbox", { name: "Cari di jurnal" }), "bonus");
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Tunggu gajian."]));
    expect(window.location.search).toBe("?q=bonus");
    type(screen.getByRole("searchbox", { name: "Cari di jurnal" }), "");
    await waitFor(() => expect(entriesOnScreen()).toHaveLength(3));
    await choose(user, "Perasaan", "Takut ketinggalan");
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Takut ketinggalan."]));
    await choose(user, "Instrumen", name);
    expect(await screen.findByRole("heading", { name: "Tidak ada entri yang cocok" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Tampilkan semua entri" }));
    await waitFor(() => expect(entriesOnScreen()).toHaveLength(3));
    expect(window.location.search).toBe("");
  });

  it("starts with the filters of the address", async () => {
    await open(ENTRIES, { address: `/behavior?instrument=${FUND.id}` });
    expect(entriesOnScreen()).toEqual(["Beli dana kas."]);
    expect(screen.getByRole("combobox", { name: "Instrumen" })).toHaveTextContent(name);
  });

  it("says how many decisions are due for review, and where to do that", async () => {
    const { user } = await open(ENTRIES, { reviews: [makeReview(), makeReview({ dueOn: shiftDate(-4) }), makeReview({ dueOn: shiftDate(1) })] });
    expect(within(screen.getByRole("region", { name: "Perlu ditinjau" })).getByText("2 keputusan sudah waktunya ditinjau.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Buka tinjauan" }));
    expect(onShowReviews).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Takut ketinggalan." }));
    expect(dialog().getByText(/Sudah waktunya/)).toBeVisible();
    expect(dialog().getByRole("link", { name: "tab Tinjauan" })).toHaveAttribute("href", "/behavior?tab=reviews");
  });

  it("says nothing about reviews when none is due", async () => {
    await open(ENTRIES, { reviews: [makeReview({ dueOn: shiftDate(1) })] });
    expect(screen.queryByRole("region", { name: "Perlu ditinjau" })).toBeNull();
  });

  it("loads the next entries and moves on to the first of them", async () => {
    const { user } = await open(Array.from({ length: 23 }, (_unused, index) => makeEntry({ thesis: `Entri ${index + 1}` })));
    expect(entriesOnScreen()).toHaveLength(20);
    expect(screen.getByText("20 entri terbaru dimuat")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(entriesOnScreen()).toHaveLength(23));
    await waitFor(() => expect(screen.getByRole("button", { name: "Entri 21" })).toHaveFocus());
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
  });

  it("says what is missing when the server has no key, without trying again by itself", async () => {
    const detail = "Jurnal belum aktif. Isi JOURNAL_ENCRYPTION_KEYS di server dulu.";
    await open();
    requests.loaded = [];
    server.use(http.get("*/v1/journal", ({ request }) => problem(request, 503, "JOURNAL_UNAVAILABLE", detail)));
    renderPage(<Journal onShowReviews={onShowReviews} />);
    expect(await screen.findByText(detail)).toBeVisible();
    expect(requests.loaded.filter((path) => path.startsWith("/api/v1/journal"))).toHaveLength(1);
  });

  it("offers to try again when it cannot be loaded", async () => {
    server.use(http.get("*/v1/journal", () => HttpResponse.error()));
    const { handlers } = journalHandlers([makeEntry({ thesis: "Kembali." })]);
    server.use(...authHandlers({ signedIn: true }).handlers, ...reviewHandlers().handlers);
    renderPage(<Journal onShowReviews={onShowReviews} />);
    await screen.findByText("Jurnal belum dapat dimuat");
    server.use(...handlers);
    await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(entriesOnScreen()).toEqual(["Kembali."]));
  });
});

import { BehaviorSignalTypeSchema, type BehaviorEvidence, type BehaviorSignal, type OutcomeReview, type Settings } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { behaviorHandlers, makeSignal, purchaseAfterRise } from "@/test/behavior-handlers";
import { moneyMarketFund } from "@/test/fixtures";
import { emptySummary } from "@/test/fixtures";
import { ledgerHandlers } from "@/test/handlers";
import { journalHandlers } from "@/test/journal-handlers";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { makeReview, reviewHandlers } from "@/test/review-handlers";
import { server } from "@/test/server";
import Behavior from "./behavior";
import { describeEvidence } from "./evidence-line";
import { SIGNALS } from "./signal-texts";

const requests = recordRequests();
const { id, assetClass, symbol, name } = moneyMarketFund;
const FUND = { id, assetClass, symbol, name };
const ALL_OFF: Settings["behaviorSignals"] = { fomo: false, loss_aversion: false, recency_bias: false, risk_drift: false, budget_drift: false };

afterEach(() => act(() => { toast.dismiss(); })); // They outlive the page.

type World = { signals?: BehaviorSignal[]; settings?: Settings; reviews?: OutcomeReview[]; address?: string };

async function open({ signals = [], settings = makeSettings(), reviews = [], address = "/behavior?tab=patterns" }: World = {}) {
  window.history.replaceState(null, "", address);
  const behavior = behaviorHandlers({ signals, settings });
  server.use(
    ...behavior.handlers, ...reviewHandlers(reviews).handlers, ...journalHandlers().handlers,
    ...authHandlers({ signedIn: true }).handlers, ...ledgerHandlers({ summary: emptySummary, transactions: [], instruments: [moneyMarketFund] }),
  );
  const view = renderPage(<><Behavior /><Toaster /></>);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user: userEvent.setup(), ...behavior, ...view };
}

const current = () => screen.queryByRole("list", { name: "Pola yang berlaku sekarang" });
const card = (type: BehaviorSignal["type"] = "fomo") => within(screen.getByRole("article", { name: SIGNALS[type].name }));
const respond = (user: UserEvent, name: string) => user.click(card().getByRole("button", { name }));
const heading = () => screen.getByRole("heading", { name: "Pola di keputusanmu" });
const gone = () => waitFor(() => expect(current()).toBeNull());

describe("the tabs", () => {
  it("keep their place in the address, and say how many reviews are due", async () => {
    const { user, container } = await open({ address: "/behavior", reviews: [makeReview()] });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Jurnal & perilaku");
    expect(screen.getByRole("tab", { name: "Jurnal" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("tab", { name: /^Tinjauan\s?, 1 sudah waktunya$/ })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Pola" }));
    await waitFor(() => expect(window.location.search).toBe("?tab=patterns"));
    expect(await screen.findByRole("heading", { name: "Pola di keputusanmu" })).toBeVisible();
    await waitFor(() => expect(container.querySelector("[aria-busy='true']")).toBeNull());
    await expectNoAxeViolations(container);
  });

  it("lead from the journal to the reviews without losing the focus", async () => {
    const { user } = await open({ address: "/behavior?tab=apa-saja", reviews: [makeReview()] });
    await user.click(await screen.findByRole("button", { name: "Buka tinjauan" }));
    expect(await screen.findByRole("heading", { name: "Kualitas proses" })).toBeVisible();
    expect(screen.getByRole("tab", { name: /^Tinjauan/ })).toHaveFocus();
  });
});

describe("patterns", () => {
  it("says so when there are none, and what is looked for", async () => {
    const { container } = await open();
    expect(screen.getByRole("heading", { name: "Belum ada pola yang terlihat" })).toBeVisible();
    for (const type of BehaviorSignalTypeSchema.options) {
      expect(screen.getByRole("switch", { name: SIGNALS[type].name })).toBeChecked();
      expect(screen.getByRole("switch", { name: SIGNALS[type].name })).toHaveAccessibleDescription(SIGNALS[type].looksFor);
    }
    await expectNoAxeViolations(container);
  });

  it("shows what was seen, how sure that is, what it means, and what it rests on", async () => {
    const journalEntryId = crypto.randomUUID();
    const signal = makeSignal({ confidence: "low", evidence: [purchaseAfterRise("2026-11-10", { journalEntryId }), purchaseAfterRise("2026-12-01", { counts: false })] });
    const { user, container } = await open({ signals: [signal] });
    expect(card().getByText(signal.summary)).toBeVisible();
    expect(card().getByText(/Rendah/)).toBeVisible();
    for (const text of [SIGNALS.fomo.meaning, signal.suggestion, signal.effect!]) expect(card().getByText(text)).toBeVisible();
    expect(card().queryByRole("list", { name: "Bukti" })).toBeNull();
    await respond(user, "Lihat 2 bukti");
    const [first, second] = within(card().getByRole("list", { name: "Bukti" })).getAllByRole("listitem");
    expect(first).toHaveTextContent(`Membeli ${name} pada 10 Nov 2026, setelah harganya naik 18,5% dalam 30 hari.`);
    expect(first).not.toHaveTextContent("Tidak dihitung");
    expect(within(first!).getByRole("link", { name: "Lihat transaksi" })).toHaveAttribute("href", `/portfolio?tab=transactions&instrument=${id}&from=2026-11-10&to=2026-11-10`);
    expect(within(first!).getByRole("link", { name: "Buka jurnal" })).toHaveAttribute("href", `/behavior?entry=${journalEntryId}`);
    expect(second).toHaveTextContent(/^Tidak dihitung\./);
    await expectNoAxeViolations(container);
    await respond(user, "Tutup bukti");
    expect(card().queryByRole("list", { name: "Bukti" })).toBeNull();
  });

  it("can be confirmed", async () => {
    const { user, state } = await open({ signals: [makeSignal()] });
    await respond(user, "Benar");
    expect(await screen.findByText("Dicatat sebagai benar")).toBeVisible();
    await waitFor(() => expect(card().getByText("Kamu benarkan")).toBeVisible());
    expect(card().queryByRole("button", { name: "Benar" })).toBeNull();
    expect(state.signals[0]).toMatchObject({ status: "confirmed", isInForce: true });
    expect(heading()).toHaveFocus();
  });

  it("can be called wrong, and be brought back as it was", async () => {
    const signal = makeSignal({ status: "corrected", note: "Hadiah.", evidence: [purchaseAfterRise("2026-10-01", { counts: false }), purchaseAfterRise("2026-11-10"), purchaseAfterRise("2026-12-01")] });
    const { user, state } = await open({ signals: [signal] });
    await respond(user, "Salah");
    await gone();
    expect(await screen.findByText(/tidak lagi memengaruhi rekomendasimu/)).toBeVisible();
    expect(state.signals[0]).toMatchObject({ status: "dismissed", isInForce: false });
    expect(heading()).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Tampilkan pola sebelumnya" }));
    await screen.findByRole("list", { name: "Pola yang tidak berlaku lagi" });
    expect(card().getByText("Kamu tandai salah")).toBeVisible();
    expect(card().queryByRole("button", { name: /^(Benar|Salah|Ubah bukti|Matikan pola ini)$/ })).toBeNull();
    await respond(user, "Kembalikan");
    await waitFor(() => expect(current()).not.toBeNull());
    expect(requests.sent.at(-1)).toMatchObject({ method: "PUT", ifMatch: '"2"', body: { excludedEvidence: ["purchase:2026-10-01"], note: "Hadiah." } });
    expect(state.signals[0]).toMatchObject({ status: "corrected", isInForce: true });
  });

  it("can be corrected by leaving evidence out", async () => {
    const { user, state } = await open({ signals: [makeSignal({ evidence: [purchaseAfterRise("2026-10-01"), purchaseAfterRise("2026-11-10"), purchaseAfterRise("2026-12-01")] })] });
    await respond(user, "Ubah bukti");
    await expectNoAxeViolations(document.body);
    const boxes = dialog().getAllByRole("checkbox");
    for (const box of boxes) expect(box).toBeChecked();
    await user.click(dialog().getByRole("checkbox", { name: /1 Okt 2026/ }));
    await user.type(dialog().getByLabelText(/^Catatan/), "Itu hadiah.");
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests.sent[0]).toMatchObject({ method: "PUT", ifMatch: '"1"', body: { excludedEvidence: ["purchase:2026-10-01"], note: "Itu hadiah." } });
    await waitFor(() => expect(card().getByText("Kamu koreksi")).toBeVisible());
    expect(card().getByText("Itu hadiah.")).toBeVisible();
    expect(state.signals[0]!.evidence.map(({ counts }) => counts)).toEqual([false, true, true]);
    expect(heading()).toHaveFocus();
    // What was left out can count again.
    await respond(user, "Ubah bukti");
    expect(dialog().getByRole("checkbox", { name: /1 Okt 2026/ })).not.toBeChecked();
    expect(dialog().getByLabelText(/^Catatan/)).toHaveValue("Itu hadiah.");
  });

  it("is over when a correction leaves too little evidence", async () => {
    const { user } = await open({ signals: [makeSignal()] });
    await respond(user, "Ubah bukti");
    await user.click(dialog().getAllByRole("checkbox")[0]!);
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    expect(await screen.findByText(/Bukti yang tersisa tidak cukup/)).toBeVisible();
    await gone();
    await user.click(screen.getByRole("button", { name: "Tampilkan pola sebelumnya" }));
    expect(await screen.findByText("Sudah berakhir")).toBeVisible();
    // With more evidence it can be in force again.
    expect(card().getByRole("button", { name: "Ubah bukti" })).toBeEnabled();
  });

  it("keeps a correction when the pattern changed meanwhile", async () => {
    const signal = makeSignal({ evidence: [purchaseAfterRise("2026-10-01"), purchaseAfterRise("2026-11-10"), purchaseAfterRise("2026-12-01")] });
    const { user, change, state } = await open({ signals: [signal] });
    await respond(user, "Ubah bukti");
    await user.click(dialog().getByRole("checkbox", { name: /1 Okt 2026/ }));
    change({ ...signal, version: 2, evidence: [...signal.evidence, purchaseAfterRise("2026-12-20")] });
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent("Pola ini baru saja berubah. Periksa lagi buktinya, lalu simpan.");
    expect(await dialog().findByRole("checkbox", { name: /20 Des 2026/ })).toBeChecked();
    expect(dialog().getByRole("checkbox", { name: /1 Okt 2026/ })).not.toBeChecked();
    await user.click(dialog().getByRole("button", { name: "Simpan koreksi" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests.sent[1]).toMatchObject({ ifMatch: '"2"', body: { excludedEvidence: ["purchase:2026-10-01"], note: null } });
    expect(state.signals[0]!.version).toBe(3);
  });

  it("can be removed, after a question", async () => {
    const { user, state } = await open({ signals: [makeSignal()] });
    await respond(user, "Hapus");
    expect(dialog().getByText(/tidak bisa dikembalikan/)).toBeVisible();
    await expectNoAxeViolations(document.body);
    await user.click(dialog().getByRole("button", { name: "Kembali" }));
    expect(state.signals).toHaveLength(1);
    expect(requests.sent).toHaveLength(0);
    await respond(user, "Hapus");
    server.use(http.delete("*/v1/behavior/signals/:id", () => HttpResponse.error(), { once: true }));
    await user.click(dialog().getByRole("button", { name: "Ya, hapus" }));
    expect(await dialog().findByRole("alert")).toBeVisible();
    await user.click(dialog().getByRole("button", { name: "Ya, hapus" }));
    expect(await screen.findByText("Pola dihapus")).toBeVisible();
    await gone();
    expect(state.signals).toHaveLength(0);
    expect(requests.sent[1]!.key).toBe(requests.sent[0]!.key);
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it("says when an answer was not saved", async () => {
    const { user, change, state } = await open({ signals: [makeSignal()] });
    change({ ...state.signals[0]!, version: 5 });
    await respond(user, "Benar");
    expect(await screen.findByText("Belum tersimpan")).toBeVisible();
    // With the newer version that was loaded since.
    await respond(user, "Benar");
    await waitFor(() => expect(state.signals[0]).toMatchObject({ status: "confirmed", version: 6 }));
  });
});

describe("switching patterns off", () => {
  it("ends one from its card, and turns it on again below", async () => {
    const { user, state } = await open({ signals: [makeSignal(), makeSignal({ type: "budget_drift", evidence: [{ kind: "month_over_budget", key: "2026-11", counts: true, month: "2026-11", deposited: "500000", budget: "200000", exceedsRemainingCash: false }] })] });
    await respond(user, "Matikan pola ini");
    await waitFor(() => expect(screen.queryByRole("article", { name: SIGNALS.fomo.name })).toBeNull());
    expect(card("budget_drift").getByText(SIGNALS.budget_drift.meaning)).toBeVisible();
    expect(screen.getByRole("switch", { name: SIGNALS.fomo.name })).not.toBeChecked();
    expect(state.settings.behaviorSignals).toEqual({ fomo: false, loss_aversion: true, recency_bias: true, risk_drift: true, budget_drift: true });
    expect(heading()).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Tampilkan pola sebelumnya" }));
    expect(await screen.findByText("Dimatikan")).toBeVisible();
    await user.click(screen.getByRole("switch", { name: SIGNALS.fomo.name }));
    await waitFor(() => expect(state.settings.behaviorSignals.fomo).toBe(true));
    expect(screen.getByRole("switch", { name: SIGNALS.fomo.name })).toBeChecked();
    expect(requests.sent.at(-1)).toMatchObject({ method: "PUT", path: "/api/v1/settings", ifMatch: '"1"' });
  });

  it("says so when all of them are off", async () => {
    const { user, container } = await open({ settings: makeSettings({ behaviorSignals: { ...ALL_OFF, risk_drift: true } }) });
    expect(screen.getByRole("heading", { name: "Belum ada pola yang terlihat" })).toBeVisible();
    await user.click(screen.getByRole("switch", { name: SIGNALS.risk_drift.name }));
    expect(await screen.findByRole("heading", { name: "Semua pola dimatikan" })).toBeVisible();
    for (const toggle of screen.getAllByRole("switch")) expect(toggle).not.toBeChecked();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Pilih yang ingin dinyalakan" }));
    expect(screen.getByRole("heading", { name: "Pola yang dicari" })).toHaveFocus();
  });

  it("goes back when it was not saved", async () => {
    const { user } = await open();
    server.use(http.put("*/v1/settings", () => HttpResponse.error()));
    await user.click(screen.getByRole("switch", { name: SIGNALS.fomo.name }));
    expect(await screen.findByText("Belum tersimpan")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("switch", { name: SIGNALS.fomo.name })).toBeChecked());
  });
});

describe("loading", () => {
  it("offers to try again", async () => {
    server.use(http.get("*/v1/behavior/signals", () => HttpResponse.error()), http.get("*/v1/settings", () => HttpResponse.error()));
    window.history.replaceState(null, "", "/behavior?tab=patterns");
    server.use(...reviewHandlers().handlers);
    renderPage(<Behavior />);
    await screen.findByText("Pola belum dapat dimuat");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    server.use(...behaviorHandlers({ signals: [makeSignal()] }).handlers);
    await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(current()).not.toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves the patterns that still count out of the earlier ones", async () => {
    const { user } = await open({ signals: [makeSignal(), makeSignal({ status: "dismissed", isInForce: false, effect: null })] });
    await user.click(screen.getByRole("button", { name: "Tampilkan pola sebelumnya" }));
    const earlier = await screen.findByRole("list", { name: "Pola yang tidak berlaku lagi" });
    expect(within(earlier).getAllByRole("article")).toHaveLength(1);
  });

  it("goes on with earlier patterns, page by page", async () => {
    const { user } = await open({ signals: Array.from({ length: 21 }, () => makeSignal({ status: "dismissed", isInForce: false, effect: null })) });
    await user.click(screen.getByRole("button", { name: "Tampilkan pola sebelumnya" }));
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(20));
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(21));
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Sembunyikan pola sebelumnya" }));
    expect(screen.queryByRole("article")).toBeNull();
  });
});

describe("the words", () => {
  const trade = { key: "x", counts: true, date: "2026-12-01", transactionId: crypto.randomUUID(), instrument: FUND };
  it.each<[BehaviorEvidence, RegExp, string[]]>([
    [{ kind: "quick_loss_sale", ...trade, heldDays: 5, lossPercent: "7.25" }, /Menjual .* pada 1 Des 2026, 5 hari setelah membeli, dengan rugi 7,25%/, [`/portfolio?tab=transactions&instrument=${id}&from=2026-12-01&to=2026-12-01`]],
    [{ kind: "holding_without_thesis", key: "x", counts: true, instrument: FUND, heldSince: "2026-01-05" }, /dimiliki sejak 5 Jan 2026, belum punya catatan alasan/, [`/portfolio#instrument-${id}`]],
    [{ kind: "recent_trend_trade", ...trade, side: "sell", recentPercent: "-12", earlierPercent: "0" }, /^Menjual .* Harganya turun 12% dalam 90 hari sebelumnya, padahal sebelum itu tidak berubah\.$/, [`/portfolio?tab=transactions&instrument=${id}&from=2026-12-01&to=2026-12-01`]],
    [{ kind: "recent_trend_trade", ...trade, side: "buy", recentPercent: "12", earlierPercent: "-3" }, /^Membeli .* naik 12% .* turun 3%\.$/, [`/portfolio?tab=transactions&instrument=${id}&from=2026-12-01&to=2026-12-01`]],
    [{ kind: "purchase_above_risk_limit", ...trade, riskLevel: 5, limit: 3 }, /Tingkat risikonya 5, sedangkan batasmu 3\./, [`/portfolio?tab=transactions&instrument=${id}&from=2026-12-01&to=2026-12-01`]],
    [{ kind: "month_over_budget", key: "x", counts: true, month: "2026-02", deposited: "500000", budget: "200000", exceedsRemainingCash: true }, /^Setoran bersih di Februari 2026 Rp\s500\.000, sedangkan budgetmu Rp\s200\.000\. Ini juga melebihi sisa pemasukanmu/, ["/portfolio?tab=transactions&type=cash_deposit&from=2026-02-01&to=2026-02-28"]],
  ])("tells every kind of evidence: %#", (evidence, text, hrefs) => {
    const described = describeEvidence(evidence);
    expect(described.text).toMatch(text);
    expect(described.links.map(({ href }) => href)).toEqual(hrefs);
  });

  it("is about decisions, and calls nobody anything", () => {
    const words = JSON.stringify(Object.values(SIGNALS));
    expect(words).not.toMatch(/\bbias\b|aversion|diagnos|gangguan|panik|serakah|emosional|ceroboh|impulsif/i);
    for (const { name, looksFor, meaning } of Object.values(SIGNALS)) for (const text of [name, looksFor, meaning]) expect(text).not.toBe("");
  });
});

import type { DecisionKind, Recommendation, RecommendationDecision, RecommendedPurchase } from "@iuno/contracts";
import { DecisionKindSchema, EmotionSchema, RecommendationActionSchema } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { Toaster } from "@/components/ui/toast";
import { EMOTION_LABELS } from "@/lib/emotions";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { emptySummary, moneyMarketFund, subscription } from "@/test/fixtures";
import { goalHandlers, makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers } from "@/test/handlers";
import { invalid } from "@/test/problems";
import { makeDecision, makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { choose, dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { DECISIONS, explainChoice } from "./decision-texts";
import RecommendationPage from "./recommendation-detail";

const requests = recordRequests();
const GOAL = makeGoal({ name: "Rumah" });
const { id, assetClass, symbol, name } = moneyMarketFund;
const FUND = { id, assetClass, symbol, name };
const STOCK = { id: "00000000-0000-4000-8000-000000000702", assetClass: "equity", symbol: "BBCA", name: "Bank Contoh" } as const;

const purchaseOf = (instrument: RecommendedPurchase["instrument"], amount: string): RecommendedPurchase =>
  ({ instrument, quantity: "100", unitPrice: "2000", amount, priceBuffer: "1000", fee: "500", total: String(Number(amount) + 1_500), minimumOrder: "10000", lotSize: "1", limitedBy: "cash" });
const buying = (...purchases: RecommendedPurchase[]): Partial<Recommendation> => ({
  action: "CONSIDER_BUY",
  summary: "Pertimbangkan membeli.",
  request: { ...makeRecommendation().request, goal: { id: GOAL.id, name: GOAL.name } },
  purchases,
});
const oneFund = buying(purchaseOf(FUND, "160000"));

async function open(overrides: Partial<Recommendation> = {}, decisions: RecommendationDecision[] = [], transactions = [] as Parameters<typeof ledgerHandlers>[0]["transactions"]) {
  const { state, handlers } = recommendationHandlers({ recommendations: [makeRecommendation({ reviewOn: shiftDate(90), ...overrides })], decisions });
  server.use(...handlers, ...goalHandlers([GOAL]).handlers, ...ledgerHandlers({ summary: emptySummary, transactions, instruments: [moneyMarketFund] }));
  const view = renderPage(<><RecommendationPage id={RECOMMENDATION_ID} /><Toaster /></>);
  const panel = await screen.findByRole("region", { name: "Keputusanmu" });
  await waitFor(() => expect(panel.querySelector("[aria-busy='true']")).toBeNull());
  return { user: userEvent.setup(), panel: within(panel), state, ...view };
}

const pick = (user: UserEvent, kind: DecisionKind) => user.click(screen.getByRole("radio", { name: new RegExp(`^${DECISIONS[kind].choice}`) }));
const save = (user: UserEvent) => user.click(screen.getByRole("button", { name: "Simpan keputusan" }));
const text = (element: HTMLElement) => element.textContent!.replace(/\s/g, " ");
const confirmation = () => screen.getByRole("checkbox", { name: /Saya membeli sendiri/ });
const saved = () => waitFor(() => expect(screen.queryByRole("button", { name: "Simpan keputusan" })).toBeNull());

describe("deciding about a recommendation", () => {
  it("comes after the reasons and the risks, and starts without a choice", async () => {
    const { container } = await open({ ...oneFund, risks: [{ code: "x", text: "Nilainya bisa turun.", factIds: [] }] });
    const titles = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(titles.indexOf("Keputusanmu")).toBeGreaterThan(titles.indexOf("Risiko"));
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    await expectNoAxeViolations(container);
  });

  it("records a rejection only with a reason", async () => {
    const { user, panel } = await open(oneFund);
    await save(user);
    expect(panel.getByText("Pilih salah satu dulu.")).toBeVisible();
    expect(screen.getByRole("radio", { name: /^Terima/ })).toHaveFocus();
    await pick(user, "reject");
    expect(panel.queryByText("Pilih salah satu dulu.")).toBeNull();
    expect(panel.queryByLabelText("Nominal yang kamu beli")).toBeNull();
    await save(user);
    expect(panel.getByLabelText("Alasan")).toHaveFocus();
    expect(panel.getByLabelText("Alasan")).toHaveAccessibleDescription(/minimal 3 huruf/);
    expect(requests.sent).toHaveLength(0);

    await user.type(panel.getByLabelText("Alasan"), "  Saya mau melunasi cicilan dulu ");
    await choose(user, /^Perasaanmu sekarang/, "Tenang");
    await save(user);
    await saved();
    expect(requests.sent).toMatchObject([{ method: "POST", path: `/api/v1/recommendations/${RECOMMENDATION_ID}/decision`, body: { decision: "reject", reason: "Saya mau melunasi cicilan dulu", emotion: "calm" } }]);
    expect(panel.getByText("Ditolak")).toBeVisible();
    expect(panel.getByText("Saya mau melunasi cicilan dulu")).toBeVisible();
    expect(panel.getByText("Perasaanmu: Tenang")).toBeVisible();
    // The form is gone, so the focus moves to what replaced it.
    expect(panel.getByText("Ditolak").closest("[tabindex='-1']")).toHaveFocus();
    // Nothing was bought, so there is nothing to write down.
    expect(panel.queryByRole("heading", { name: "Transaksimu" })).toBeNull();
  });

  it("drops an objection that another choice does not have", async () => {
    const { user, panel } = await open(oneFund);
    await pick(user, "reject");
    await save(user);
    expect(panel.getByLabelText("Alasan")).toBeInvalid();
    await pick(user, "accept");
    expect(panel.getByLabelText(/^Alasan/)).toBeValid();
  });

  describe("during a consideration pause", () => {
    const soon = () => new Date(Date.now() + 3_600_000).toISOString();
    const pause = () => screen.queryByRole("region", { name: "Jeda pertimbangan" });

    it("says until when, and lets the user go on with a reason", async () => {
      const { user, panel, state, container } = await open({ ...oneFund, pausedUntil: soon() });
      expect(pause()).toHaveTextContent(/^Jeda pertimbangan sampai \d+ \w+ \d{4}, \d\d\.\d\d WIB.*tetap melanjutkan sekarang dengan menulis alasan/);
      expect(within(pause()!).getByRole("link", { name: "Lihat atau koreksi polanya" })).toHaveAttribute("href", "/behavior?tab=patterns");
      expect(screen.getByRole("radio", { name: /^Terima/ })).toBeEnabled();
      await expectNoAxeViolations(container);
      await pick(user, "accept");
      await user.type(panel.getByLabelText("Nominal yang kamu beli"), "160000");
      await user.click(confirmation());
      await save(user);
      // Not optional, unlike after the pause.
      expect(panel.getByLabelText("Alasan")).toHaveFocus();
      expect(panel.getByLabelText("Alasan")).toHaveAccessibleDescription(/minimal 3 huruf.*Kenapa tidak menunggu/);
      expect(requests.sent).toHaveLength(0);
      await user.type(panel.getByLabelText("Alasan"), "Sudah direncanakan");
      await save(user);
      await saved();
      expect(state.decisions).toMatchObject([{ decision: "accept", reason: "Sudah direncanakan", actualAmount: "160000" }]);
    });

    it("asks nothing more once it is over", async () => {
      const { user, panel, state } = await open({ ...oneFund, pausedUntil: new Date(Date.now() - 60_000).toISOString() });
      expect(pause()).toBeNull();
      await pick(user, "accept");
      await user.type(panel.getByLabelText("Nominal yang kamu beli"), "160000");
      await user.click(confirmation());
      expect(panel.getByLabelText("Alasan (opsional)")).toBeVisible();
      await save(user);
      await saved();
      expect(state.decisions).toMatchObject([{ decision: "accept", reason: null }]);
    });

    it("also shows what the API says when only that knows about it", async () => {
      const { user, panel, state } = await open(oneFund);
      state.recommendations = [makeRecommendation({ ...oneFund, pausedUntil: soon() })];
      await pick(user, "accept");
      await user.type(panel.getByLabelText("Nominal yang kamu beli"), "160000");
      await user.click(confirmation());
      await save(user);
      await waitFor(() => expect(panel.getByLabelText(/^Alasan/)).toHaveFocus());
      expect(panel.getByLabelText(/^Alasan/)).toHaveAccessibleDescription(/masih dalam jeda pertimbangan/);
      expect(state.decisions).toHaveLength(0);
    });
  });

  it("shows the limits of the advice where the decision is made", async () => {
    const { panel, state } = await open(oneFund);
    const form = screen.getByRole("button", { name: "Simpan keputusan" }).closest("form")!;
    expect(within(form).getByText(state.recommendations[0]!.disclaimer.text)).toBeVisible();
    expect(panel.getByRole("button", { name: "Simpan keputusan" })).toBeVisible();
  });

  it("asks when to look again before it puts a decision off", async () => {
    const { user, panel } = await open(oneFund);
    await pick(user, "defer");
    await user.type(panel.getByLabelText("Alasan"), "Tunggu gajian");
    await user.type(panel.getByLabelText("Lihat lagi pada"), shiftDate(0));
    await save(user);
    expect(panel.getByLabelText("Lihat lagi pada")).toHaveAccessibleDescription("Pilih tanggal setelah hari ini.");
    expect(panel.getByLabelText("Lihat lagi pada")).toHaveFocus();
    await user.clear(panel.getByLabelText("Lihat lagi pada"));
    await user.type(panel.getByLabelText("Lihat lagi pada"), shiftDate(1));
    await save(user);
    await saved();
    expect(requests.sent.map(({ body }) => body)).toEqual([{ decision: "defer", reason: "Tunggu gajian", reviewOn: shiftDate(1), emotion: null }]);
    expect(panel.getByText("Ditunda")).toBeVisible();
    expect(panel.getByText(/^Lihat lagi pada/)).toBeVisible();
  });

  it("accepts with another amount than proposed, and only after the user confirms who buys", async () => {
    const { user, panel, container } = await open(oneFund);
    await pick(user, "accept");
    const amount = panel.getByLabelText("Nominal yang kamu beli");
    expect(amount).toHaveValue("");
    expect(amount).toHaveAccessibleDescription(/usulan Iuno, Rp\s160\.000/);
    expect(confirmation()).not.toBeChecked();
    await save(user);
    expect(amount).toHaveFocus();
    await user.type(amount, "160000");
    expect(panel.queryByText(/di atas usulan/)).toBeNull();
    await user.clear(amount);
    await user.type(amount, "250000,50");
    expect(text(panel.getByText(/di atas usulan/))).toBe("Rp 90.000,50 di atas usulan. Iuno belum memeriksa nominal ini terhadap batas porsi dan kas yang bisa kamu investasikan, yaitu Rp 200.000.");
    await save(user);
    expect(confirmation()).toHaveFocus();
    expect(confirmation()).toHaveAccessibleDescription(/Centang ini dulu/);
    expect(requests.sent).toHaveLength(0);
    await expectNoAxeViolations(container);

    await user.click(confirmation());
    await save(user);
    await saved();
    expect(requests.sent.map(({ body }) => body)).toEqual([{ decision: "accept", actualAmount: "250000.50", reason: null, emotion: null }]);
    expect(text(panel.getByText(/^Nominal/))).toBe("Nominal Rp 250.000,50");
    await expectNoAxeViolations(container);
  });

  it.each(RecommendationActionSchema.options.filter((action) => action !== "CONSIDER_BUY"))("asks for no amount when %s is accepted", async (action) => {
    const { user, panel } = await open({ action });
    await pick(user, "accept");
    expect(panel.queryByLabelText("Nominal yang kamu beli")).toBeNull();
    expect(panel.queryByRole("checkbox")).toBeNull();
    await user.type(panel.getByLabelText(/^Alasan/), "ok");
    await save(user);
    expect(panel.getByLabelText(/^Alasan/)).toHaveAccessibleDescription(/minimal 3 huruf/);
    await user.clear(panel.getByLabelText(/^Alasan/));
    await save(user);
    await saved();
    expect(requests.sent.map(({ body }) => body)).toEqual([{ decision: "accept", actualAmount: null, reason: null, emotion: null }]);
    expect(panel.queryByRole("heading", { name: "Transaksimu" })).toBeNull();
  });

  it("says so in the form when the result is no longer current", async () => {
    const { user, panel } = await open({ ...oneFund, freshUntil: `${shiftDate(-2)}T10:00:00.000Z` });
    await pick(user, "reject");
    expect(panel.queryByText(/sudah terlalu lama/)).toBeNull();
    await pick(user, "accept");
    expect(panel.getByText(/sudah terlalu lama/)).toBeVisible();
  });

  it("adds a new decision and keeps the earlier ones", async () => {
    const before = [makeDecision({ decision: "defer", reason: "Tunggu gajian", reviewOn: "2026-12-30" })];
    const { user, panel } = await open(oneFund, before);
    expect(panel.queryByRole("list", { name: "Keputusan sebelumnya" })).toBeNull();
    await user.click(panel.getByRole("button", { name: "Ubah keputusan" }));
    expect(screen.getByRole("radio", { name: /^Terima/ })).toHaveFocus();
    expect(screen.getByRole("radio", { name: /^Terima/ })).not.toBeChecked();
    // What was decided stays in sight while deciding again.
    expect(within(panel.getByRole("list", { name: "Keputusan sebelumnya" })).getByText("Ditunda")).toBeVisible();
    await user.click(panel.getByRole("button", { name: "Batal" }));
    expect(panel.getByRole("button", { name: "Ubah keputusan" })).toHaveFocus();

    for (const reason of ["Harganya naik", "Harganya naik lagi"]) {
      await user.click(panel.getByRole("button", { name: "Ubah keputusan" }));
      await pick(user, "reject");
      await user.type(panel.getByLabelText("Alasan"), reason);
      await save(user);
      await saved();
    }
    expect(new Set(requests.sent.map(({ key }) => key)).size).toBe(2);
    const earlier = within(panel.getByRole("list", { name: "Keputusan sebelumnya" })).getAllByRole("listitem");
    expect(earlier.map((item) => /Harganya naik|Tunggu gajian/.exec(item.textContent!)?.[0])).toEqual(["Harganya naik", "Tunggu gajian"]);
    expect(panel.getByText("Harganya naik lagi")).toBeVisible();
  });

  it("sends the same decision under the same key after a lost answer", async () => {
    const { user, panel } = await open(oneFund);
    server.use(http.post("*/v1/recommendations/:id/decision", () => HttpResponse.error(), { once: true }));
    await pick(user, "reject");
    await user.type(panel.getByLabelText("Alasan"), "Tidak cocok");
    await save(user);
    expect(await panel.findByRole("alert")).toBeVisible();
    expect(panel.getByLabelText("Alasan")).toHaveValue("Tidak cocok");
    await save(user);
    await saved();
    expect(requests.sent).toHaveLength(2);
    expect(requests.sent[1]!.key).toBe(requests.sent[0]!.key);
  });

  it("puts what the API rejects next to its field", async () => {
    const { user, panel } = await open(oneFund);
    server.use(http.post("*/v1/recommendations/:id/decision", ({ request }) => invalid(request, [{ path: ["body", "reviewOn"], code: "custom", message: "Pilih tanggal setelah hari ini." }])));
    await pick(user, "defer");
    await user.type(panel.getByLabelText("Alasan"), "Nanti saja");
    await user.type(panel.getByLabelText("Lihat lagi pada"), shiftDate(1));
    await save(user);
    await waitFor(() => expect(panel.getByLabelText("Lihat lagi pada")).toHaveFocus());
    expect(panel.getByLabelText("Lihat lagi pada")).toHaveAccessibleDescription("Pilih tanggal setelah hari ini.");
    expect(panel.queryByRole("alert")).toBeNull();
  });

  it("says that earlier decisions could not be loaded instead of asking again", async () => {
    server.use(...recommendationHandlers({ recommendations: [makeRecommendation(oneFund)] }).handlers);
    server.use(http.get("*/v1/recommendations/:id/decisions", () => new HttpResponse(null, { status: 400 })));
    renderPage(<RecommendationPage id={RECOMMENDATION_ID} />);
    expect(await screen.findByRole("heading", { name: "Keputusanmu belum dapat dimuat" })).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("the purchase after accepting", () => {
  const accepted = (actualAmount: string) => [makeDecision({ decision: "accept", actualAmount })];

  it("opens a form that is filled in, and saves nothing by itself", async () => {
    const { user, panel } = await open(oneFund, accepted("250000.50"));
    await user.click(await panel.findByRole("button", { name: `Catat pembelian ${FUND.name}` }));
    const form = dialog();
    expect(form.getByRole("combobox", { name: "Jenis transaksi" })).toHaveTextContent("Subscription reksa dana");
    expect(form.getByText(FUND.name)).toBeVisible();
    expect(form.getByLabelText("Nominal pembelian")).toHaveValue("250.000,5");
    // Only the confirmation of the bank or broker has these.
    expect(form.getByLabelText("Jumlah unit")).toHaveValue("");
    expect(form.getByLabelText("NAB per unit")).toHaveValue("");
    expect(form.getByRole("combobox", { name: /^Untuk tujuan/ })).toHaveTextContent("Rumah");
    expect(form.getByText(/berasal dari rekomendasi yang kamu terima/)).toBeVisible();
    await user.click(form.getByRole("button", { name: "Batal" }));
    expect(panel.getByRole("button", { name: `Catat pembelian ${FUND.name}` })).toHaveFocus();
    expect(requests.sent).toHaveLength(0);
  });

  it("links what is saved to the recommendation, and shows it", async () => {
    const { user, panel } = await open(oneFund, accepted("150000"));
    await user.click(await panel.findByRole("button", { name: `Catat pembelian ${FUND.name}` }));
    await user.type(dialog().getByLabelText("NAB per unit"), "1500");
    expect(dialog().getByLabelText("Jumlah unit")).toHaveValue("100");
    await user.click(dialog().getByRole("button", { name: "Simpan transaksi" }));
    const list = await panel.findByRole("list", { name: "Transaksi yang mengikuti rekomendasi ini" });
    expect(text(within(list).getByRole("listitem"))).toMatch(/Subscription reksa dana.*Rp 150\.000$/);
    expect(requests.sent).toMatchObject([{ path: "/api/v1/portfolio/transactions", body: { type: "subscription", instrumentId: FUND.id, grossAmount: "150000", quantity: "100", unitPrice: "1500", goalId: GOAL.id, recommendationId: RECOMMENDATION_ID } }]);
    // It can come in parts, but a second time is a different question.
    expect(panel.getByRole("button", { name: `Catat lagi ${FUND.name}` })).toHaveFocus();
  });

  it.each([
    ["the proposal", "1160000", ["160.000", "1.000.000"]],
    ["another amount, which does not tell how much went where", "900000", ["", ""]],
  ])("offers every purchase of a plan for several, after accepting %s", async (_case, actualAmount, amounts) => {
    const { user, panel } = await open(buying(purchaseOf(FUND, "160000"), purchaseOf(STOCK, "1000000")), accepted(actualAmount));
    for (const [index, instrument] of [FUND, STOCK].entries()) {
      await user.click(await panel.findByRole("button", { name: `Catat pembelian ${instrument.name}` }));
      // The stock is not in the catalog that was loaded, and is known all the same.
      expect(dialog().getByText(instrument.name)).toBeVisible();
      expect(dialog().getByRole("combobox", { name: "Jenis transaksi" })).toHaveTextContent(index === 0 ? "Subscription reksa dana" : "Beli saham/obligasi");
      expect(dialog().getByLabelText("Nominal pembelian")).toHaveValue(amounts[index]);
      await user.click(dialog().getByRole("button", { name: "Batal" }));
    }
  });

  it("keeps showing what was recorded after the user changes their mind", async () => {
    const { panel } = await open(oneFund, [makeDecision({ decision: "reject", reason: "Berubah pikiran" }), ...accepted("160000")], [{ ...subscription, recommendationId: RECOMMENDATION_ID }, subscription]);
    const list = await panel.findByRole("list", { name: "Transaksi yang mengikuti rekomendasi ini" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(panel.queryByRole("button", { name: /^Catat/ })).toBeNull();
  });

  it("warns against recording twice when it cannot tell what was recorded", async () => {
    const { panel, queryClient } = await open(oneFund, accepted("160000"));
    expect(panel.queryByText(/supaya tidak tercatat dua kali/)).toBeNull();
    server.use(http.get("*/v1/portfolio/transactions", () => new HttpResponse(null, { status: 400 })));
    void queryClient.resetQueries({ queryKey: ["portfolio"] });
    expect(await panel.findByText(/supaya tidak tercatat dua kali/)).toBeVisible();
  });
});

describe("the words", () => {
  it("knows every decision, action, and emotion", () => {
    expect(Object.keys(DECISIONS).sort()).toEqual([...DecisionKindSchema.options].sort());
    expect(Object.keys(EMOTION_LABELS).sort()).toEqual([...EmotionSchema.options].sort());
    for (const kind of DecisionKindSchema.options) for (const action of RecommendationActionSchema.options) expect(explainChoice(kind, action)).not.toBe("");
  });
});

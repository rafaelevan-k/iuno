import { RecommendationActionSchema, type Recommendation } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { scenarios } from "@/test/handlers";
import { makeRecommendation, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { choose } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { ACTIONS } from "./actions";
import RecommendationHistory from "./history";

const record = recordRequests();
const id = (number: number) => `00000000-0000-4000-8000-0000000006${String(number).padStart(2, "0")}`;
const make = (number: number, overrides: Partial<Recommendation> = {}) => makeRecommendation({ id: id(number), summary: `Hasil ${number}.`, ...overrides });

beforeEach(() => window.history.replaceState(null, "", "/recommendations"));

function open(recommendations: Recommendation[]) {
  const { state, handlers } = recommendationHandlers({ recommendations });
  server.use(...handlers);
  return { user: userEvent.setup(), state, ...renderPage(<RecommendationHistory />) };
}
const list = () => screen.findByRole("list", { name: "Riwayat rekomendasi" });
const summaries = async () => within(await list()).getAllByRole("link").map((link) => link.textContent);
const status = () => screen.getByRole("status", { busy: false }).textContent;

describe("the history of recommendations", () => {
  it("lists every kind of result, with what it was for and what was left", async () => {
    const { container } = open(RecommendationActionSchema.options.map((action, index) => make(index + 1, {
      action, ...(index === 0 ? { request: { ...makeRecommendation().request, goal: { id: id(90), name: "Rumah" } }, remainingCash: "40000.50", confidence: { level: "low", reasons: makeRecommendation().confidence.reasons } } : {}),
    })));
    const items = within(await list()).getAllByRole("listitem");
    expect(items.map((item) => Object.values(ACTIONS).find(({ label }) => within(item).queryByText(label))?.label)).toEqual(RecommendationActionSchema.options.map((action) => ACTIONS[action].label));
    expect(within(items[0]!).getByRole("link", { name: "Hasil 1." })).toHaveAttribute("href", `/recommendations/${id(1)}`);
    expect(items[0]!.textContent.replace(/\s/g, " ")).toMatch(/24 Des 2026, 10\.00 WIB.*Tujuan Rumah.*Diajukan Rp 200\.000.*Sisa kas Rp 40\.000,50.*Keyakinan rendah/);
    expect(items[1]!).toHaveTextContent("Semua tujuan aktif");
    expect(status()).toBe("6 rekomendasi");
    await expectNoAxeViolations(container);
  });

  it("says how old the prices behind each result are, and when that is too old", async () => {
    const pricesFrom = { oldest: "2026-12-20T10:00:00.000Z", newest: "2026-12-23T10:00:00.000Z" };
    open([
      make(1, { pricesFrom, freshUntil: `${shiftDate(3)}T10:00:00.000Z` }),
      make(2, { pricesFrom, freshUntil: `${shiftDate(-2)}T10:00:00.000Z` }),
      make(3),
    ]);
    const [current, outdated, without] = within(await list()).getAllByRole("listitem");
    expect(current).toHaveTextContent(/Harga per 20 Des 2026, 17\.00 WIB$/);
    expect(outdated).toHaveTextContent(/Harga per 20 Des 2026, 17\.00 WIB, sudah terlalu lama$/);
    expect(without).toHaveTextContent(/Tidak memakai harga$/);
  });

  it("shows one kind of result and keeps the choice in the address", async () => {
    const { user } = open([make(1), make(2, { action: "WATCH" }), make(3)]);
    expect(await summaries()).toEqual(["Hasil 1.", "Hasil 2.", "Hasil 3."]);
    await choose(user, "Hasil", "Pantau dulu");
    await waitFor(async () => expect(await summaries()).toEqual(["Hasil 2."]));
    expect(window.location.search).toBe("?action=WATCH");
    await choose(user, "Hasil", "Semua hasil");
    await waitFor(async () => expect(await summaries()).toHaveLength(3));
    expect(window.location.search).toBe("");
  });

  it("starts from the kind in the address and offers everything when there is none", async () => {
    window.history.replaceState(null, "", "/recommendations?action=REVIEW");
    const { user, container } = open([make(1)]);
    expect(await screen.findByRole("heading", { name: 'Belum ada hasil "Tinjau portofolio"' })).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Tampilkan semua" }));
    expect(await summaries()).toEqual(["Hasil 1."]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("ignores a kind that it does not know", async () => {
    window.history.replaceState(null, "", "/recommendations?action=SELL_ALL");
    open([make(1)]);
    expect(await summaries()).toEqual(["Hasil 1."]);
  });

  it("loads the next ones on request and goes on where the reading stopped", async () => {
    const { user } = open(Array.from({ length: 23 }, (_, index) => make(index + 1)));
    expect(await summaries()).toHaveLength(20);
    expect(status()).toBe("20 rekomendasi terbaru dimuat");
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Hasil 21." })).toHaveFocus());
    expect(await summaries()).toHaveLength(23);
    expect(status()).toBe("23 rekomendasi");
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
    expect(record.loaded.filter((path) => path.includes("/v1/recommendations?"))).toHaveLength(2);
  });

  it("invites to ask for the first one", async () => {
    const { container } = open([]);
    expect(await screen.findByRole("heading", { name: "Belum ada rekomendasi" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Minta yang pertama" })).toHaveAttribute("href", "/recommendations/new");
    await expectNoAxeViolations(container);
  });

  it("tries again after a failure", async () => {
    server.use(...scenarios.offline());
    renderPage(<RecommendationHistory />);
    expect(await screen.findByRole("heading", { name: "Rekomendasi belum dapat dimuat" })).toBeVisible();
    server.use(...recommendationHandlers({ recommendations: [make(1)] }).handlers);
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await summaries()).toEqual(["Hasil 1."]);
  });

  it("keeps what is there when the next ones cannot be loaded", async () => {
    const { user, state } = open(Array.from({ length: 21 }, (_, index) => make(index + 1)));
    await list();
    server.use(http.get("*/v1/recommendations", () => HttpResponse.error()));
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    expect(await screen.findByRole("heading", { name: "Rekomendasi berikutnya belum dapat dimuat" })).toBeVisible();
    expect(await summaries()).toHaveLength(20);
    server.use(...recommendationHandlers({ recommendations: state.recommendations }).handlers);
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(async () => expect(await summaries()).toHaveLength(21));
  });
});

import type { Instrument } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { formatDate } from "@/lib/format";
import { expectNoAxeViolations } from "@/test/axe";
import { shiftDate } from "@/test/dates";
import { scenarios } from "@/test/handlers";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { priceHandlers } from "@/test/price-handlers";
import { renderPage } from "@/test/render";
import { choose, dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { makeWatched, watchlistHandlers } from "@/test/watchlist-handlers";
import Explore from "./explore";
import InstrumentDetail from "./instrument-detail";

// The drawing itself has no size here.
vi.mock("@/components/charts/time-chart", () => ({ default: () => <div /> }));

const requests = recordRequests();
const priceOf = (daysAgo: number, unitPrice: string, quality: "valid" | "stale" | "warning") => ({ unitPrice, asOf: `${shiftDate(-daysAgo)}T09:00:00.000Z`, source: "Bursa", quality });
const share = makeInstrument({ id: "00000000-0000-4000-8000-000000000301", name: "Bank Contoh", symbol: "BCTH", assetClass: "equity", issuerOrManager: "Bank Contoh Tbk", minimumPurchase: "912500", price: priceOf(0, "9125", "valid") });
const fund = makeInstrument({ id: "00000000-0000-4000-8000-000000000302", name: "Dana Kas Harian", minimumPurchase: "10000", price: priceOf(9, "1523.4567", "stale") });
const bond = makeInstrument({ id: "00000000-0000-4000-8000-000000000303", name: "Obligasi Ritel", symbol: null, assetClass: "government_bond", issuerOrManager: "Pemerintah" });
const below = (unitPrice: string, changeNeededPercent: string | null, reached: boolean | null = false) => ({ direction: "below" as const, unitPrice, changeNeededPercent, reached });
const watchedShare = makeWatched(share, { note: "Lihat laporan kuartal", targetPrice: below("9000", "-1.36"), targetYield: "6.5", reviewOn: shiftDate(5) });

const plain = (element: HTMLElement) => element.textContent?.replace(/\s/g, " ");
const cards = () => within(screen.getByRole("list", { name: "Instrumen yang dipantau" })).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
const card = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("li")!;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const settled = () => waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());

function useApi({ instruments = [share, fund, bond], ...options }: { instruments?: Instrument[] } & Parameters<typeof watchlistHandlers>[0] = {}) {
  const catalog = instrumentHandlers(instruments);
  const api = watchlistHandlers({ instruments, ...options });
  server.use(...api.handlers, ...priceHandlers(catalog.state).handlers, ...catalog.handlers);
  return api.state;
}

async function renderExplore(query = "?tab=watchlist") {
  window.history.replaceState(null, "", `/explore${query}`);
  const user = userEvent.setup();
  const view = renderPage(<><Explore /><Toaster /></>);
  await settled();
  return { user, ...view };
}

async function fill(user: UserEvent, values: Partial<Record<"Alasan memantau" | "Target harga" | "Tanggal tinjau" | "Target imbal hasil" | "Catatan", string>>) {
  for (const [label, value] of Object.entries(values)) {
    const input = dialog().getByLabelText(new RegExp(`^${label}`));
    await user.clear(input);
    if (value) await user.type(input, value);
  }
}

beforeEach(() => { window.history.replaceState(null, "", "/explore"); });
afterEach(() => { act(() => { toast.dismiss(); }); });

describe("the watchlist", () => {
  it("shows the distance to the target, how old the price is, and whether one purchase fits the budget", async () => {
    useApi({ items: [watchedShare, makeWatched(fund, { targetPrice: { direction: "above", unitPrice: "1600", changeNeededPercent: "5.02", reached: false } })] });
    const { container } = await renderExplore();
    const first = card("Bank Contoh");
    expect(first).toHaveTextContent("Menunggu harga turun");
    expect(first).toHaveTextContent("Lihat laporan kuartal");
    await waitFor(() => expect(plain(first)).toContain("Kurang Rp 712.500 dari budget bulananmu"));
    expect(plain(first)).toContain("Rp 9.125");
    expect(plain(first)).toContain("(hari ini)Terkini");
    expect(plain(first)).toContain("Target hargaRp 9.000 atau kurangTurun 1,36% lagi");
    expect(plain(first)).toContain(`${formatDate(shiftDate(5))}dalam 5 hari`);
    expect(plain(first)).toContain("6,5% per tahunCatatan saja");

    const second = card("Dana Kas Harian");
    expect(plain(second)).toContain("(9 hari yang lalu)Kedaluwarsa");
    expect(plain(second)).toContain("Target NABRp 1.600 atau lebihNaik 5,02% lagi, menurut harga lama");
    expect(plain(second)).toContain("Cukup dengan budget bulananmu, sisa Rp 190.000");
    await expectNoAxeViolations(container);
  });

  it("asks for a recommendation about an instrument that can be bought", async () => {
    useApi({ items: [watchedShare, makeWatched({ ...bond, status: "matured" })] });
    await renderExplore();
    expect(within(card("Bank Contoh")).getByRole("link", { name: "Minta rekomendasi untuk Bank Contoh" })).toHaveAttribute("href", `/recommendations/new?instrument=${share.id}`);
    expect(within(card("Obligasi Ritel")).queryByRole("link", { name: /Minta rekomendasi/ })).toBeNull();
  });

  it("puts what needs attention first, and says what it is", async () => {
    useApi({
      items: [
        makeWatched(share),
        makeWatched(fund, { alerts: [{ type: "stale_price", since: "2026-12-21T03:00:00.000Z" }, { type: "review_due", since: "2026-12-22T03:00:00.000Z" }] }),
        makeWatched(bond),
      ],
    });
    await renderExplore();
    expect(cards()).toEqual(["Dana Kas Harian", "Bank Contoh", "Obligasi Ritel"]);
    expect(screen.getByText("3 instrumen dipantau, 1 perlu perhatian")).toHaveAttribute("role", "status");
    expect(screen.getByRole("tab", { name: "Watchlist 1 perlu perhatian" })).toBeInTheDocument();
    const alerts = within(card("Dana Kas Harian")).getByRole("list", { name: "Perlu perhatian" });
    expect(within(alerts).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Harga perlu diperbarui sejak 21 Des 2026", "Saatnya ditinjau sejak 22 Des 2026"]);
    expect(within(card("Bank Contoh")).queryByRole("list")).toBeNull();
  });

  it.each([
    ["a reached target", priceOf(0, "8900", "valid"), below("9000", "1.12", true), "Sudah tercapai"],
    ["a doubtful price", priceOf(0, "5000", "warning"), below("9000", "80", true), "Sudah tercapai, tetapi harganya perlu dicek"],
    ["a tiny distance", priceOf(0, "9000.1", "valid"), below("9000", "0"), "Hampir tercapai"],
    ["no price", null, below("9000", null, null), "Jaraknya belum bisa dihitung tanpa harga"],
  ])("explains %s", async (_name, price, targetPrice, text) => {
    useApi({ items: [makeWatched({ ...share, price }, { targetPrice })] });
    await renderExplore();
    expect(within(card("Bank Contoh")).getByText(text)).toBeInTheDocument();
  });

  it("invents nothing that is unknown", async () => {
    server.use(...onboardingHandlers().handlers);
    useApi({ items: [makeWatched(bond), makeWatched(share)] });
    await renderExplore();
    expect(within(card("Obligasi Ritel")).getAllByText("Belum diketahui")).toHaveLength(2);
    expect(card("Obligasi Ritel")).not.toHaveTextContent("Rp");
    expect(card("Obligasi Ritel")).toHaveTextContent("Belum ada harga pasar");
    expect(await screen.findByRole("link", { name: "kondisi keuanganmu" })).toHaveAttribute("href", "/onboarding");
    expect(card("Bank Contoh")).not.toHaveTextContent("budget");
  });

  it("explains how to begin", async () => {
    useApi();
    const { user } = await renderExplore();
    expect(screen.getByText("Belum ada yang dipantau")).toBeInTheDocument();
    await user.click(button("Buka katalog"));
    expect(screen.getByRole("heading", { level: 2, name: "Daftar instrumen" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("says that it could not load, and tries again", async () => {
    server.use(...scenarios.offline());
    const { user } = await renderExplore();
    expect(screen.getByText("Watchlist belum dapat dimuat")).toBeInTheDocument();
    expect(screen.queryByText("Belum ada yang dipantau")).toBeNull();
    useApi({ items: [watchedShare] });
    await user.click(button("Coba lagi"));
    await waitFor(() => expect(cards()).toEqual(["Bank Contoh"]));
  });
});

describe("starting to watch", () => {
  it("goes from the catalog to the form and back", async () => {
    useApi();
    const { user } = await renderExplore("");
    await user.click(button("Pantau Bank Contoh"));
    expect(screen.getByRole("dialog", { name: "Pantau Bank Contoh" })).toBeInTheDocument();
    expect(plain(screen.getByRole("dialog"))).toContain("Terakhir Rp 9.125 pada");
    await expectNoAxeViolations(screen.getByRole("dialog"));
    await fill(user, { "Alasan memantau": "Dividen rutin", "Target harga": "9000", "Target imbal hasil": "6,5", "Tanggal tinjau": shiftDate(30), Catatan: "Baris satu" });
    await choose(user, "Beri tahu saat", "Harga naik sampai target");
    await user.click(button("Mulai pantau"));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests.sent).toMatchObject([{
      method: "POST", path: "/api/v1/watchlist",
      body: { instrumentId: share.id, reason: "Dividen rutin", note: "Baris satu", targetPrice: { direction: "above", unitPrice: "9000" }, targetYield: "6.5", reviewOn: shiftDate(30) },
    }]);
    expect(await screen.findByText("Mulai dipantau")).toBeInTheDocument();
    expect(button("Dipantau, ubah pantauan Bank Contoh")).toHaveFocus();
    await user.click(screen.getByRole("tab", { name: "Watchlist" }));
    expect(cards()).toEqual(["Bank Contoh"]);
    expect(window.location.search).toBe("?tab=watchlist");
  });

  it("needs only a reason", async () => {
    useApi();
    const { user } = await renderExplore("");
    await user.click(button("Pantau Dana Kas Harian"));
    await user.click(button("Mulai pantau"));
    const reason = dialog().getByLabelText("Alasan memantau");
    expect(reason).toHaveAccessibleDescription(expect.stringContaining("Tulis alasanmu, minimal 3 huruf."));
    expect(reason).toHaveFocus();
    await user.type(reason, "Dana darurat");
    await user.click(button("Mulai pantau"));
    await waitFor(() => expect(requests.sent).toMatchObject([{ body: { reason: "Dana darurat", note: null, targetPrice: null, targetYield: null, reviewOn: null } }]));
  });

  it.each([
    ["Target harga", "0", "Isi target lebih dari nol, atau kosongkan."],
    ["Target imbal hasil", "101", "Isi persen lebih dari 0 dan paling banyak 100, atau kosongkan."],
    ["Tanggal tinjau", shiftDate(-1), "Pilih hari ini atau sesudahnya."],
  ] as const)("checks %s before sending", async (field, value, message) => {
    useApi();
    const { user } = await renderExplore("");
    await user.click(button("Pantau Bank Contoh"));
    await fill(user, { "Alasan memantau": "Dividen rutin", [field]: value });
    await user.click(button("Mulai pantau"));
    expect(await dialog().findByText(message)).toBeInTheDocument();
    expect(requests.sent).toEqual([]);
  });

  it("keeps what was typed when saving fails, and sends the same change again", async () => {
    useApi();
    const { user } = await renderExplore("");
    server.use(http.post("*/v1/watchlist", () => HttpResponse.error(), { once: true }));
    await user.click(button("Pantau Bank Contoh"));
    await fill(user, { "Alasan memantau": "Dividen rutin" });
    await user.click(button("Mulai pantau"));
    expect(await dialog().findByRole("alert")).toHaveTextContent("API Iuno belum dapat dijangkau");
    await user.click(button("Mulai pantau"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests.sent).toHaveLength(2);
    expect(requests.sent[0]?.key).toBe(requests.sent[1]?.key);
  });

  it("still shows the catalog when the watchlist cannot be loaded", async () => {
    useApi();
    server.use(http.get("*/v1/watchlist", () => HttpResponse.error()));
    await renderExplore("");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Pantau/ })).toBeNull());
    expect(screen.getByRole("link", { name: "Bank Contoh" })).toBeInTheDocument();
  });
});

describe("changing and removing", () => {
  it("changes only what was changed, for the version on screen", async () => {
    useApi({ items: [watchedShare] });
    const { user } = await renderExplore();
    await user.click(button("Ubah pantauan Bank Contoh"));
    expect(dialog().getByLabelText(/^Target harga/)).toHaveValue("9.000");
    await fill(user, { "Alasan memantau": "Alasan baru", Catatan: "" });
    await user.click(button("Simpan perubahan"));
    await waitFor(() => expect(card("Bank Contoh")).toHaveTextContent("Alasan baru"));
    expect(requests.sent).toMatchObject([{
      method: "PUT", ifMatch: '"1"',
      body: { reason: "Alasan baru", note: null, targetPrice: { direction: "below", unitPrice: "9000" }, targetYield: "6.5", reviewOn: shiftDate(5) },
    }]);
    expect(button("Ubah pantauan Bank Contoh")).toHaveFocus();
  });

  it("sends nothing when nothing changed, and leaves an overdue date alone", async () => {
    const reviewOn = shiftDate(-3);
    useApi({ items: [{ ...watchedShare, reviewOn }] });
    const { user } = await renderExplore();
    await user.click(button("Ubah pantauan Bank Contoh"));
    await user.click(button("Simpan perubahan"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests.sent).toEqual([]);

    await user.click(button("Ubah pantauan Bank Contoh"));
    await fill(user, { "Alasan memantau": "Alasan baru" });
    await user.click(button("Simpan perubahan"));
    await waitFor(() => expect(requests.sent).toMatchObject([{ body: { reviewOn } }]));
  });

  it("does not overwrite what was changed elsewhere", async () => {
    const state = useApi({ items: [watchedShare] });
    const { user } = await renderExplore();
    await user.click(button("Ubah pantauan Bank Contoh"));
    state.items = [{ ...watchedShare, version: 2, reason: "Dari ponsel" }];
    await fill(user, { "Alasan memantau": "Alasan baru" });
    await user.click(button("Simpan perubahan"));
    expect(await dialog().findByRole("alert")).toHaveTextContent("sudah diubah dari tempat lain");
    await user.click(button("Batal"));
    expect(card("Bank Contoh")).toHaveTextContent("Dari ponsel");
  });

  it("removes at once, and puts everything back when that is undone", async () => {
    const overdue = { ...watchedShare, reviewOn: shiftDate(-3) };
    useApi({ items: [overdue, makeWatched(fund)] });
    const { user } = await renderExplore();
    await user.click(button("Hapus Bank Contoh dari watchlist"));
    await waitFor(() => expect(cards()).toEqual(["Dana Kas Harian"]));
    expect(screen.getByRole("heading", { level: 2, name: "Watchlist" })).toHaveFocus();
    expect(requests.sent).toMatchObject([{ method: "DELETE", path: `/api/v1/watchlist/${overdue.id}`, ifMatch: '"1"' }]);

    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(cards()).toEqual(["Bank Contoh", "Dana Kas Harian"]));
    expect(requests.sent[1]).toMatchObject({
      method: "POST",
      body: { instrumentId: share.id, reason: overdue.reason, note: overdue.note, targetPrice: { direction: "below", unitPrice: "9000" }, targetYield: "6.5", reviewOn: overdue.reviewOn },
    });
    expect(await screen.findByText("Dipantau lagi")).toBeInTheDocument();
  });

  it("offers to try again when undoing fails", async () => {
    useApi({ items: [watchedShare] });
    const { user } = await renderExplore();
    await user.click(button("Hapus Bank Contoh dari watchlist"));
    server.use(http.post("*/v1/watchlist", () => HttpResponse.error(), { once: true }));
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    expect(await screen.findByText("Bank Contoh belum dipantau lagi")).toBeInTheDocument();
    await user.click(button("Coba lagi"));
    await waitFor(() => expect(cards()).toEqual(["Bank Contoh"]));
    expect(requests.sent[1]?.key).toBe(requests.sent[2]?.key);
  });

  it("keeps an instrument that could not be removed", async () => {
    useApi({ items: [watchedShare] });
    const { user } = await renderExplore();
    server.use(http.delete("*/v1/watchlist/:id", () => HttpResponse.error()));
    await user.click(button("Hapus Bank Contoh dari watchlist"));
    expect(await screen.findByText("Bank Contoh masih dipantau")).toBeInTheDocument();
    expect(cards()).toEqual(["Bank Contoh"]);
    expect(screen.queryByRole("button", { name: "Urungkan" })).toBeNull();
  });
});

describe("on the page of an instrument", () => {
  const panel = () => within(screen.getByRole("region", { name: "Watchlist" }));
  async function renderDetail() {
    const user = userEvent.setup();
    const view = renderPage(<><InstrumentDetail id={share.id} /><Toaster /></>);
    await screen.findByRole("heading", { level: 1, name: share.name });
    await waitFor(() => expect(panel().getByRole("button", { name: /antau/ })).toBeInTheDocument());
    return { user, ...view };
  }

  it("starts, shows, and stops watching", async () => {
    useApi();
    const { user, container } = await renderDetail();
    expect(panel().getByText(/belum memantau/)).toBeInTheDocument();
    await user.click(button("Pantau"));
    await fill(user, { "Alasan memantau": "Dividen rutin", "Target harga": "9000" });
    await user.click(button("Mulai pantau"));
    expect(await panel().findByText("Dividen rutin")).toBeInTheDocument();
    expect(panel().getByText("Turun 5% lagi")).toBeInTheDocument();
    await waitFor(() => expect(button("Ubah pantauan")).toHaveFocus());
    await settled();
    await expectNoAxeViolations(container);

    await user.click(button("Hapus dari watchlist"));
    expect(await panel().findByText(/belum memantau/)).toBeInTheDocument();
    expect(button("Pantau")).toHaveFocus();
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    expect(await panel().findByText("Dividen rutin")).toBeInTheDocument();
  });

  it("checks the alerts again after a new price", async () => {
    const state = useApi({ items: [watchedShare] });
    const { user } = await renderDetail();
    expect(panel().getByText("Turun 1,36% lagi")).toBeInTheDocument();
    state.items = [{ ...watchedShare, targetPrice: below("9000", "1.12", true), alerts: [{ type: "price_target", since: "2026-12-23T03:00:00.000Z" }] }];
    await user.click(button("Catat harga"));
    await user.type(dialog().getByLabelText("Harga per unit"), "8900");
    await user.click(button("Simpan harga"));
    expect(await panel().findByText("Target tercapai sejak 23 Des 2026")).toBeInTheDocument();
  });
});

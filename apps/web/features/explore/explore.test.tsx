import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { todayInJakarta } from "@/lib/format";
import { expectNoAxeViolations } from "@/test/axe";
import { scenarios } from "@/test/handlers";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { renderPage } from "@/test/render";
import { choose, dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import Explore from "./explore";

const requests = recordRequests();
const instrumentId = (number: number) => `00000000-0000-4000-8000-0000000002${String(number).padStart(2, "0")}`;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const checked = { source: "Prospektus 2026", verifiedOn: "2026-12-01" };
const fees = { buy: { percent: "0", fixed: "0", minimum: "0" }, sell: { percent: "0", fixed: "0", minimum: "0" }, annualPercent: "1.5" };
const liquidity = { access: "daily", settlementDays: 1, lockUpMonths: 0, notes: null } as const;

const fund = makeInstrument({
  id: instrumentId(1), name: "Dana Kas Harian", symbol: "DKH", issuerOrManager: "Manajer Kas",
  minimumOrder: "10000", lotSize: "0.0001", fees, riskLevel: 1, horizonMonthsMinimum: 0, liquidity, category: "Pasar uang", benchmark: "Bunga deposito",
  price: { unitPrice: "1523.4567", asOf: daysAgo(1), source: "Situs manajer investasi", quality: "valid" }, minimumPurchase: "10000", metadata: checked,
});
const share = makeInstrument({
  id: instrumentId(2), name: "Bank Contoh", symbol: "BCTH", assetClass: "equity", issuerOrManager: "Bank Contoh Tbk", lotSize: "100", riskLevel: 6,
  price: { unitPrice: "9125", asOf: daysAgo(40), source: "Impor CSV", quality: "stale" }, minimumPurchase: "912500", metadata: checked,
});
const bond = makeInstrument({ id: instrumentId(3), name: "Obligasi Ritel", symbol: null, assetClass: "government_bond", issuerOrManager: "Pemerintah" });
const old = makeInstrument({ id: instrumentId(4), name: "Dana Lama", status: "unavailable" });

const open = (query = "") => window.history.replaceState(null, "", `/explore${query}`);
const rows = () => within(screen.getByRole("table", { name: "Instrumen" })).getAllByRole("row").slice(1);
const names = () => rows().map((row) => within(row).getByRole("link").textContent);
const row = (name: string) => within(rows()[names().indexOf(name)]!);
const listed = () => requests.loaded.filter((path) => path.includes("/v1/instruments"));

async function renderExplore() {
  const user = userEvent.setup();
  const view = renderPage(<><Explore /><Toaster /></>);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, ...view };
}

function useCatalog(...instruments: Parameters<typeof instrumentHandlers>) {
  const api = instrumentHandlers(...instruments);
  server.use(...api.handlers);
  return api.state;
}

beforeEach(() => { open(); });
afterEach(() => { vi.unstubAllGlobals(); act(() => { toast.dismiss(); }); });

describe("the list", () => {
  it("shows what a purchase takes and how far each price can be relied on", async () => {
    useCatalog([fund, share, bond, old]);
    const { container } = await renderExplore();
    expect(names()).toEqual(["Bank Contoh", "Dana Kas Harian", "Obligasi Ritel"]);
    expect(screen.getByText("3 instrumen")).toHaveAttribute("role", "status");

    const good = row("Dana Kas Harian");
    expect(good.getByText("Rp 10.000")).toBeInTheDocument();
    expect(good.getByText("Rp 1.523,4567")).toBeInTheDocument();
    // Only what is wrong with a price is worth a label.
    expect(good.queryByText(/Terkini|Kedaluwarsa/)).toBeNull();
    expect(good.getByText(/Sumber: Situs manajer investasi/)).toBeInTheDocument();
    expect(good.getByText("Lengkap")).toBeInTheDocument();

    const outdated = row("Bank Contoh");
    expect(outdated.getByText("Kedaluwarsa")).toBeInTheDocument();
    expect(outdated.getByText(/40 hari yang lalu/)).toBeInTheDocument();
    expect(outdated.getByText("Belum lengkap")).toBeInTheDocument();
    expect(outdated.getByText(/^Kurang minimum pembelian, biaya/)).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("calls an unknown value unknown, never zero", async () => {
    useCatalog([bond]);
    await renderExplore();
    const unknown = row("Obligasi Ritel");
    expect(unknown.getByText("Belum diketahui")).toBeInTheDocument();
    expect(unknown.getByText("Belum ada harga pasar")).toBeInTheDocument();
    expect(unknown.getByText("Belum diperiksa")).toBeInTheDocument();
    expect(rows()[0]).not.toHaveTextContent("Rp");
  });

  it("marks what costs more than the monthly budget, with the difference", async () => {
    useCatalog([fund, share, bond]);
    await renderExplore();
    await waitFor(() => expect(row("Bank Contoh").getByText(/di atas budget bulananmu/)).toHaveTextContent("Rp 712.500 di atas budget bulananmu"));
    expect(row("Dana Kas Harian").queryByText(/budget/)).toBeNull();
    expect(row("Obligasi Ritel").queryByText(/budget/)).toBeNull();
  });

  it("asks for the budget when there is none, and marks nothing", async () => {
    server.use(...onboardingHandlers().handlers);
    useCatalog([share]);
    await renderExplore();
    expect(await screen.findByRole("link", { name: "kondisi keuanganmu" })).toHaveAttribute("href", "/onboarding");
    expect(screen.queryByText(/di atas budget/)).toBeNull();
  });

  it("goes on after the first page", async () => {
    useCatalog(Array.from({ length: 27 }, (_, index) => makeInstrument({ id: instrumentId(index + 10), name: `Dana ${String(index + 1).padStart(2, "0")}` })));
    const { user } = await renderExplore();
    expect(screen.getByText("25 instrumen pertama dimuat")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Muat berikutnya" }));
    await waitFor(() => expect(rows()).toHaveLength(27));
    expect(screen.queryByRole("button", { name: "Muat berikutnya" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Lengkapi data Dana 26" })).toHaveFocus());
  });

  it("says that it could not load, and tries again", async () => {
    server.use(...scenarios.offline());
    const { user } = await renderExplore();
    expect(screen.getByText("Katalog belum dapat dimuat")).toBeInTheDocument();
    expect(screen.queryByText("Katalog masih kosong")).toBeNull();
    useCatalog([fund]);
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(names()).toEqual(["Dana Kas Harian"]));
  });
});

describe("filters", () => {
  it("are kept in the address and sent to the API", async () => {
    useCatalog([fund, share, bond, old]);
    const { user, container } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await choose(user, "Kelas aset", "Saham");
    await waitFor(() => expect(names()).toEqual(["Bank Contoh"]));
    await choose(user, "Harga", "Kedaluwarsa");
    await waitFor(() => expect(window.location.search).toBe("?class=equity&price=stale"));
    await waitFor(() => expect(listed().at(-1)).toContain("assetClass=equity&priceQuality=stale&status=active&sort=name&limit=25"));
    expect(screen.getByRole("button", { name: "Filter (2)" })).toHaveAttribute("aria-expanded", "true");
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Hapus filter" }));
    await waitFor(() => expect(names()).toHaveLength(3));
    expect(window.location.search).toBe("");
  });

  it("come from the address, and leave out what cannot be read", async () => {
    open("?q=dana&status=all&risk=9&max=banyak&class=cash&sort=price&months=-1");
    useCatalog([fund, share, old]);
    await renderExplore();
    expect(names()).toEqual(["Dana Kas Harian", "Dana Lama"]);
    expect(row("Dana Lama").getByText("Tidak lagi dijual")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("dana");
    expect(listed()).toEqual(["/api/v1/instruments?search=dana&status=all&sort=name&limit=25"]);
  });

  it("offer the monthly budget as the limit, and say what a limit leaves out", async () => {
    useCatalog([fund, share, bond]);
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.queryByText(/tidak ikut tampil/)).toBeNull();
    await user.click(await screen.findByRole("button", { name: /^Pakai budget bulanan, Rp\s200\.000$/ }));
    await waitFor(() => expect(names()).toEqual(["Dana Kas Harian"]));
    expect(window.location.search).toBe("?max=200000");
    expect(screen.getByLabelText("Minimum pembelian paling banyak")).toHaveValue("200.000");
    expect(screen.getByText(/belum diketahui tidak ikut tampil/)).toBeInTheDocument();
  });

  it("change the order without counting as a filter", async () => {
    useCatalog([fund, share, bond]);
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await choose(user, "Urutkan", "Minimum terkecil");
    await waitFor(() => expect(names()).toEqual(["Dana Kas Harian", "Bank Contoh", "Obligasi Ritel"]));
    expect(screen.queryByRole("button", { name: "Hapus filter" })).toBeNull();
  });

  it("open over the list on a phone", async () => {
    vi.stubGlobal("matchMedia", (media: string) => Object.assign(new EventTarget(), { media, matches: false }));
    useCatalog([fund, share]);
    const { user } = await renderExplore();
    expect(screen.queryByRole("combobox", { name: "Kelas aset" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    expect(dialog().getByRole("heading", { name: "Filter" })).toBeInTheDocument();
    await choose(user, "Kelas aset", "Saham");
    await user.click(dialog().getByRole("button", { name: "Lihat hasil" }));
    await waitFor(() => expect(names()).toEqual(["Bank Contoh"]));
    expect(screen.getByRole("button", { name: "Filter (1)" })).toHaveFocus();
  });
});

describe("nothing to show", () => {
  it("because of the filters is not an empty catalog", async () => {
    open("?q=tidak+ada");
    useCatalog([fund]);
    const { user } = await renderExplore();
    expect(screen.getByText("Tidak ada instrumen yang cocok")).toBeInTheDocument();
    expect(screen.queryByText("Katalog masih kosong")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tampilkan semua instrumen" }));
    await waitFor(() => expect(names()).toEqual(["Dana Kas Harian"]));
    expect(screen.getByRole("heading", { name: "Daftar instrumen" })).toHaveFocus();
  });

  it("because the catalog is empty says how to fill it", async () => {
    useCatalog([]);
    const { user } = await renderExplore();
    expect(screen.getByText("Katalog masih kosong")).toBeInTheDocument();
    expect(screen.queryByText("Tidak ada instrumen yang cocok")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tambah instrumen pertama" }));
    expect(dialog().getByRole("heading", { name: "Tambah instrumen" })).toBeInTheDocument();
  });
});

describe("the form", () => {
  it("adds an instrument of which only the name is known", async () => {
    const state = useCatalog([]);
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Tambah instrumen" }));
    await expectNoAxeViolations(screen.getByRole("dialog"));
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    expect(dialog().getByRole("textbox", { name: "Nama" })).toHaveAccessibleDescription(/Isi nama instrumennya/);
    expect(requests.sent).toEqual([]);

    await choose(user, "Kelas aset", "Saham");
    await user.type(dialog().getByRole("textbox", { name: "Nama" }), "Bank Contoh");
    await user.type(dialog().getByRole("textbox", { name: /^Kode/ }), "bcth");
    await user.type(dialog().getByRole("textbox", { name: "Perusahaan" }), "Bank Contoh Tbk");
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    await waitFor(() => expect(names()).toEqual(["Bank Contoh"]));
    expect(state.saved).toEqual([{ assetClass: "equity", symbol: "BCTH", name: "Bank Contoh", issuerOrManager: "Bank Contoh Tbk" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Tambah instrumen" })).toHaveFocus();
    expect(await screen.findByText("Instrumen ditambahkan")).toBeInTheDocument();
  });

  it("completes what is known, with a source and a date", async () => {
    const state = useCatalog([bond]);
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Lengkapi data Obligasi Ritel" }));
    await user.type(dialog().getByRole("textbox", { name: /^Minimum pembelian/ }), "1000000");
    await user.type(dialog().getByRole("textbox", { name: /^Kupon per tahun/ }), "6,25");
    await choose(user, /^Kupon dibayar/, "Setiap bulan");
    await user.type(dialog().getByRole("textbox", { name: /^Pokok per unit/ }), "1000000");
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    expect(dialog().getByRole("textbox", { name: /^Sumber/ })).toHaveAccessibleDescription(/Tulis dari mana data ini/);
    expect(dialog().getByLabelText(/^Diperiksa tanggal/)).toHaveAccessibleDescription(/Isi kapan data ini kamu periksa/);
    expect(requests.sent).toEqual([]);

    await user.type(dialog().getByRole("textbox", { name: /^Sumber/ }), "Memorandum informasi");
    await user.type(dialog().getByLabelText(/^Diperiksa tanggal/), "2026-12-20");
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    await waitFor(() => expect(row("Obligasi Ritel").getByText("Rp 1.000.000")).toBeInTheDocument());
    expect(state.saved).toEqual([expect.objectContaining({ minimumOrder: "1000000", couponRate: "6.25", couponsPerYear: 12, faceValue: "1000000", riskLevel: null, metadataSource: "Memorandum informasi", metadataVerifiedOn: "2026-12-20" })]);
    expect(state.saved[0]).not.toHaveProperty("name");
    expect(requests.sent[0]?.ifMatch).toBe('"1"');
    expect(screen.getByRole("button", { name: "Lengkapi data Obligasi Ritel" })).toHaveFocus();
  });

  it("shows what is stored, and sends only what changed", async () => {
    const state = useCatalog([fund]);
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Ubah data Dana Kas Harian" }));
    expect(dialog().getByRole("textbox", { name: /^Minimum pembelian/ })).toHaveValue("10.000");
    expect(dialog().getByRole("textbox", { name: /^Biaya pengelolaan/ })).toHaveValue("1,5");
    expect(dialog().getByRole("combobox", { name: /^Tingkat risiko/ })).toHaveTextContent("1 dari 7");
    expect(dialog().queryByRole("textbox", { name: /^Kupon/ })).toBeNull();
    const manager = dialog().getByRole("textbox", { name: "Manajer investasi" });
    await user.clear(manager);
    await user.type(manager, "Manajer Baru");
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.saved).toEqual([{ issuerOrManager: "Manajer Baru" }]);

    await user.click(screen.getByRole("button", { name: "Ubah data Dana Kas Harian" }));
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.saved).toHaveLength(1);
  });

  it("can make a fact unknown again", async () => {
    const known = makeInstrument({ ...bond, minimumOrder: "1000000", minimumPurchase: "1000000", metadata: checked });
    const state = useCatalog([known]);
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Lengkapi data Obligasi Ritel" }));
    for (const name of [/^Minimum pembelian/, /^Sumber/]) await user.clear(dialog().getByRole("textbox", { name }));
    await user.clear(dialog().getByLabelText(/^Diperiksa tanggal/));
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    await waitFor(() => expect(state.saved).toEqual([expect.objectContaining({ minimumOrder: null, metadataSource: "Prospektus 2026", metadataVerifiedOn: todayInJakarta() })]));
  });

  it("keeps what was typed when the server refuses it", async () => {
    useCatalog([]);
    server.use(http.post("*/v1/instruments", () => HttpResponse.error()));
    const { user } = await renderExplore();
    await user.click(screen.getByRole("button", { name: "Tambah instrumen" }));
    await user.type(dialog().getByRole("textbox", { name: "Nama" }), "Dana Baru");
    await user.type(dialog().getByRole("textbox", { name: "Manajer investasi" }), "Manajer");
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    expect(await dialog().findByRole("alert")).toBeInTheDocument();
    useCatalog([]);
    await user.click(dialog().getByRole("button", { name: "Simpan instrumen" }));
    await waitFor(() => expect(names()).toEqual(["Dana Baru"]));
    expect(requests.sent[1]?.key).toBe(requests.sent[0]?.key);
  });
});

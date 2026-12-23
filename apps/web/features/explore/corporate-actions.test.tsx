import type { CorporateAction, Instrument } from "@iuno/contracts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { corporateActionHandlers, makeAction } from "@/test/corporate-action-handlers";
import { shiftDate } from "@/test/dates";
import { summary } from "@/test/fixtures";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { makePrice, priceHandlers } from "@/test/price-handlers";
import { renderPage } from "@/test/render";
import { dialog } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import InstrumentDetail from "./instrument-detail";

vi.mock("@/components/charts/time-chart", () => ({ default: ({ points }: { points: { price: number }[] }) => <div role="img" aria-label="Grafik">{points.map(({ price }) => price).join(" ")}</div> }));

const requests = recordRequests();
const splitDay = shiftDate(-10);
const share = makeInstrument({ id: "00000000-0000-4000-8000-000000000204", name: "Iuno Nusantara", symbol: "IUNO", assetClass: "equity", price: { unitPrice: "1200", asOf: `${shiftDate(-1)}T09:00:00.000Z`, source: "BEI", quality: "valid" } });
const bond = makeInstrument({ id: "00000000-0000-4000-8000-000000000203", name: "Obligasi Ritel", symbol: null, assetClass: "government_bond", issuerOrManager: "Pemerintah", maturityDate: splitDay });
const fund = makeInstrument({ price: null });

/** A hundred units that cost Rp500.000, and five times as many once a split counts. */
async function open(instrument: Instrument, { actions = [], refusal = null, held = true }: { actions?: CorporateAction[]; refusal?: string | null; held?: boolean } = {}) {
  const corporate = corporateActionHandlers(actions, refusal);
  const catalog = instrumentHandlers([instrument]);
  const isSplit = () => corporate.state.actions.some(({ cancelledAt, unitsAfter }) => cancelledAt === null && unitsAfter === "5");
  const history = http.get("*/v1/instruments/:id/prices", () => HttpResponse.json({
    items: [makePrice(instrument.id, shiftDate(-1), "1200"), makePrice(instrument.id, shiftDate(-20), "5000", { adjustedUnitPrice: isSplit() ? "1000" : "5000" })],
    pageInfo: { hasNextPage: false, nextCursor: null },
  }));
  const portfolio = http.get("*/v1/portfolio/summary", ({ request }) => {
    const split = isSplit() && !new URL(request.url).searchParams.has("asOf");
    const holding = { ...summary.holdings[0]!, instrument: { ...summary.holdings[0]!.instrument, id: instrument.id, symbol: instrument.symbol, name: instrument.name, assetClass: instrument.assetClass }, quantity: split ? "500" : "100", costBasis: "500000", averageUnitCost: split ? "1000" : "5000" };
    return HttpResponse.json({ ...summary, holdings: held ? [holding] : [] });
  });
  server.use(history, portfolio, ...corporate.handlers, ...priceHandlers(catalog.state).handlers, ...catalog.handlers);
  const user = userEvent.setup();
  const view = renderPage(<><InstrumentDetail id={instrument.id} /><Toaster /></>);
  await screen.findByRole("heading", { level: 1, name: instrument.name });
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, state: corporate.state, ...view };
}
const panel = (name: string) => within(screen.getByRole("region", { name }));
const setDate = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const effect = () => screen.getByRole("region", { name: "Pengaruh ke kepemilikanmu" });
async function choose(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  await user.click(dialog().getByRole("combobox", { name: label }));
  await user.click(screen.getByRole("option", { name: option }));
}

afterEach(() => { act(() => { toast.dismiss(); }); });

describe("corporate actions of an instrument", () => {
  it("records a split after showing what it does, and updates the page", async () => {
    const { user, state } = await open(share);
    expect(screen.getByRole("img", { name: "Grafik" })).toHaveTextContent("5000 1200");
    const trigger = screen.getByRole("button", { name: "Catat aksi korporasi" });
    await user.click(trigger);
    setDate("Tanggal efektif", splitDay);
    await user.type(dialog().getByLabelText("Jumlah unit sebelum"), "1");
    await user.type(dialog().getByLabelText("Menjadi"), "5");
    await waitFor(() => expect(effect()).toHaveTextContent(/100 unit\s*→\s*menjadi\s*500 unit/));
    expect(effect()).toHaveTextContent(/Rp\s5\.000\s*→\s*menjadi\s*Rp\s1\.000/);
    expect(effect()).toHaveTextContent(/ModalRp\s500\.000Tidak berubah/);
    // Just before midnight in Jakarta, so nothing of the day itself counts.
    expect(requests.loaded).toContain(`/api/v1/portfolio/summary?asOf=${encodeURIComponent(`${shiftDate(-11)}T16:59:59.999Z`)}`);
    await expectNoAxeViolations(document.body);

    await user.type(dialog().getByLabelText("Sumber"), "Pengumuman BEI");
    await user.click(dialog().getByRole("button", { name: "Simpan" }));
    expect(await panel("Aksi korporasi").findByText("1 unit menjadi 5 unit")).toBeInTheDocument();
    expect(state.recorded).toEqual([{ type: "stock_split", effectiveDate: splitDay, unitsBefore: "1", unitsAfter: "5", fractionRule: "keep", source: "Pengumuman BEI" }]);
    expect(await panel("Kepemilikanmu").findByText("500 unit")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("img", { name: "Grafik" })).toHaveTextContent("1000 1200"));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("asks for bonus shares the way they are announced", async () => {
    const { user, state } = await open(share);
    await user.click(screen.getByRole("button", { name: "Catat aksi korporasi" }));
    await choose(user, "Jenis", "Saham bonus");
    setDate("Tanggal efektif", splitDay);
    await user.type(dialog().getByLabelText("Setiap memegang"), "30");
    await user.type(dialog().getByLabelText("Mendapat bonus"), "1");
    await waitFor(() => expect(effect()).toHaveTextContent("103,333333 unit"));
    await choose(user, "Pecahan sisa", "Dibulatkan ke bawah");
    await waitFor(() => expect(effect()).toHaveTextContent(/→\s*menjadi\s*103 unit/));
    await user.type(dialog().getByLabelText("Sumber"), "BEI");
    await user.click(dialog().getByRole("button", { name: "Simpan" }));
    expect(await panel("Aksi korporasi").findByText("1 saham bonus untuk setiap 30 saham")).toBeInTheDocument();
    expect(panel("Aksi korporasi").getByText(/Pecahan dibulatkan ke bawah/)).toBeInTheDocument();
    expect(state.recorded).toMatchObject([{ type: "bonus_shares", unitsBefore: "30", unitsAfter: "31", fractionRule: "down" }]);
  });

  it("shows what a matured bond repays, and that the money must still be recorded", async () => {
    const { user, state } = await open(bond);
    await user.click(screen.getByRole("button", { name: "Catat jatuh tempo" }));
    expect(dialog().getByLabelText("Tanggal jatuh tempo")).toHaveValue(splitDay);
    expect(dialog().queryByLabelText("Pecahan sisa")).toBeNull();
    await user.type(dialog().getByLabelText("Pokok per unit"), "5100");
    await waitFor(() => expect(effect()).toHaveTextContent(/Pokok yang akan kamu terimaRp\s510\.000/));
    expect(effect()).toHaveTextContent("catat sebagai transaksi jual");
    await user.type(dialog().getByLabelText("Sumber"), "Kemenkeu");
    await user.click(dialog().getByRole("button", { name: "Simpan" }));
    expect(await panel("Aksi korporasi").findByText("Pokok Rp 5.100 per unit")).toBeInTheDocument();
    expect(state.recorded).toEqual([{ type: "bond_maturity", effectiveDate: splitDay, principalPerUnit: "5100", source: "Kemenkeu" }]);
  });

  it("offers a fund only what can happen to a fund", async () => {
    const { user } = await open(fund, { held: false });
    await user.click(screen.getByRole("button", { name: "Catat pembagian unit" }));
    expect(dialog().queryByLabelText("Jenis")).toBeNull();
    expect(dialog().queryByLabelText("Pecahan sisa")).toBeNull();
    setDate("Tanggal efektif", shiftDate(3));
    await user.type(dialog().getByLabelText("Jumlah unit sebelum"), "1");
    await user.type(dialog().getByLabelText("Menjadi"), "1,0125");
    await waitFor(() => expect(effect()).toHaveTextContent("Kamu tidak memiliki instrumen ini sekarang"));
  });

  it("explains what is missing or cannot be", async () => {
    const { user } = await open(share);
    await user.click(screen.getByRole("button", { name: "Catat aksi korporasi" }));
    await choose(user, "Jenis", "Reverse split");
    await user.click(dialog().getByRole("button", { name: "Simpan" }));
    expect(await dialog().findByText("Isi tanggal efektifnya.")).toBeInTheDocument();
    expect(dialog().getAllByText("Isi angka lebih dari nol.")).toHaveLength(2);
    expect(dialog().getByText(/^Tulis dari mana informasinya/)).toBeInTheDocument();
    expect(dialog().getByLabelText("Tanggal efektif")).toHaveFocus();
    await expectNoAxeViolations(document.body);
    await user.type(dialog().getByLabelText("Jumlah unit sebelum"), "1");
    await user.type(dialog().getByLabelText("Menjadi"), "5");
    expect(await dialog().findByText("Harus lebih sedikit daripada sebelumnya.")).toBeInTheDocument();
    expect(requests.sent).toEqual([]);
  });

  it("says why recorded sales stand in the way, and keeps what was typed", async () => {
    const { user } = await open(share, { refusal: "Unit yang sudah tercatat terjual melebihi unit yang dimiliki." });
    await user.click(screen.getByRole("button", { name: "Catat aksi korporasi" }));
    setDate("Tanggal efektif", splitDay);
    await user.type(dialog().getByLabelText("Jumlah unit sebelum"), "1");
    await user.type(dialog().getByLabelText("Menjadi"), "2");
    await user.type(dialog().getByLabelText("Sumber"), "BEI");
    await user.click(dialog().getByRole("button", { name: "Simpan" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent("melebihi unit yang dimiliki");
    expect(dialog().getByLabelText("Menjadi")).toHaveValue("2");
    await user.click(dialog().getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(requests.sent).toHaveLength(2));
    expect(requests.sent[1]?.key).toBe(requests.sent[0]?.key);
  });

  it("cancels after asking, and keeps the action in sight", async () => {
    const { user, container } = await open(share, { actions: [makeAction(share.id, { effectiveDate: splitDay })] });
    expect(panel("Kepemilikanmu").getByText("500 unit")).toBeInTheDocument();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: /^Batalkan stock split/ }));
    expect(dialog().getByRole("heading", { name: "Batalkan stock split ini?" })).toBeInTheDocument();
    expect(requests.sent).toEqual([]);
    await user.click(dialog().getByRole("button", { name: "Ya, batalkan" }));
    expect(await panel("Aksi korporasi").findByText("Dibatalkan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Batalkan stock split/ })).toBeNull();
    expect(await panel("Kepemilikanmu").findByText("100 unit")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("stays open when the cancellation is refused", async () => {
    const { user } = await open(share, { actions: [makeAction(share.id)], refusal: "Koreksi penjualannya dulu." });
    await user.click(screen.getByRole("button", { name: /^Batalkan stock split/ }));
    await user.click(dialog().getByRole("button", { name: "Ya, batalkan" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent("Koreksi penjualannya dulu.");
  });

  it("marks an action that has yet to happen", async () => {
    await open(share, { actions: [makeAction(share.id, { effectiveDate: shiftDate(5) })] });
    expect(panel("Aksi korporasi").getByText("Belum berlaku")).toBeInTheDocument();
  });
});

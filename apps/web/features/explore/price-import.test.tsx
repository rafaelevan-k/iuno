import type { PriceImportPreview, PriceImportRow } from "@iuno/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { priceHandlers } from "@/test/price-handlers";
import { renderPage } from "@/test/render";
import { choose } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { PriceImport } from "./price-import";

const requests = recordRequests();
const fund = makeInstrument({ name: "Dana Kas" });
const row = (rowNumber: number, status: PriceImportRow["status"], overrides: Partial<PriceImportRow> = {}): PriceImportRow =>
  ({ rowNumber, status, issues: [], instrument: { id: fund.id, name: fund.name, symbol: fund.symbol }, date: "2026-12-21", unitPrice: String(1500 + rowNumber), replaces: null, ...overrides });
const makePreview = (rows: PriceImportRow[]): PriceImportPreview => {
  const count = (status: PriceImportRow["status"]) => rows.filter((item) => item.status === status).length;
  return { delimiter: ";", counts: { total: rows.length, valid: count("valid"), warning: count("warning"), unchanged: count("unchanged"), error: count("error") }, rows };
};
const PREVIEW = makePreview([
  row(1, "valid"),
  row(2, "valid", { replaces: "1400" }),
  row(3, "warning", { issues: [{ field: "unitPrice", message: "Jauh dari harga sebelumnya." }] }),
  row(4, "unchanged"),
  row(5, "error", { date: null, issues: [{ field: "date", message: "Tanggal tidak terbaca." }] }),
]);

type User = ReturnType<typeof userEvent.setup>;
function open(query = "", options: Parameters<typeof priceHandlers>[1] = {}) {
  window.history.replaceState(null, "", `/explore/import${query}`);
  const catalog = instrumentHandlers([fund]);
  const prices = priceHandlers(catalog.state, { preview: PREVIEW, ...options });
  server.use(...prices.handlers, ...catalog.handlers);
  return { user: userEvent.setup({ applyAccept: false }), state: prices.state, ...renderPage(<PriceImport />) };
}
const onStep = (name: string) => waitFor(() => expect(screen.getByRole("heading", { level: 2, name })).toHaveFocus());
const pick = (user: User, header: string) => user.upload(screen.getByLabelText("Pilih file CSV"), new File([`${header}\r\n21/12/2026;Dana Kas;1.501,25`], "nab.csv"));
const check = (user: User) => user.click(screen.getByRole("button", { name: "Periksa file" }));
async function review(user: User) {
  await pick(user, "Tanggal;Nama instrumen;Harga per unit");
  await onStep("Cocokkan kolom");
  await user.type(screen.getByLabelText("Sumber harga"), "Situs manajer");
  await choose(user, "Format tanggal", /^Hari\/bulan\/tahun/);
  await check(user);
  await onStep("Periksa hasil");
}

beforeEach(() => { window.history.replaceState(null, "", "/explore/import"); });

describe("importing prices", () => {
  it("stores the usable rows, and unusual ones only when chosen", async () => {
    const { user, state, container } = open();
    await expectNoAxeViolations(container);
    await review(user);
    expect(state.previewed[0]).toMatchObject({ source: "Situs manajer", format: { delimiter: ";", dateFormat: "DD/MM/YYYY", numberFormat: "id", columns: { date: "Tanggal", unitPrice: "Harga per unit", instrumentName: "Nama instrumen" } } });
    expect(state.previewed[0]).not.toHaveProperty("instrumentId");
    await expectNoAxeViolations(container);

    const table = within(screen.getByRole("table", { name: "Isi file" }));
    expect(table.getAllByRole("checkbox").map((box) => box.getAttribute("aria-checked"))).toEqual(["true", "true", "false"]);
    expect(table.getByText("Tanggal tidak terbaca.")).toBeInTheDocument();
    expect(table.getByText(/^Mengganti/)).toHaveTextContent(/Rp\s1\.400/);
    expect(screen.getByText("2 harga dipilih")).toBeInTheDocument();

    await user.click(table.getByRole("checkbox", { name: /^1\./ }));
    await user.click(table.getByRole("checkbox", { name: /^3\./ }));
    await user.click(screen.getByRole("button", { name: "Simpan harga" }));
    await onStep("Selesai");
    expect(state.committed).toMatchObject([{ skipRows: [1], acceptRows: [3], source: "Situs manajer" }]);
    expect(screen.getByText("2 harga disimpan.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buka Jelajahi" })).toHaveAttribute("href", "/explore");
  });

  it("shows only the rows of one kind, and long files in parts", async () => {
    const { user } = open("", { preview: makePreview([...Array.from({ length: 60 }, (_, index) => row(index + 1, "valid")), row(61, "error", { issues: [{ field: null, message: "Baris rusak." }] })]) });
    await review(user);
    const count = () => within(screen.getByRole("table", { name: "Isi file" })).getAllByRole("row").length - 1;
    expect(count()).toBe(50);
    await user.click(screen.getByRole("button", { name: "Tampilkan baris berikutnya" }));
    expect(count()).toBe(61);
    await user.click(screen.getByRole("button", { name: "Bermasalah (1)" }));
    expect(count()).toBe(1);
    expect(screen.getByText("60 harga dipilih")).toBeInTheDocument();
  });

  it("needs no instrument column for the file of one instrument", async () => {
    const { user, state } = open(`?instrument=${fund.id}`);
    expect(await screen.findByRole("link", { name: "Dana Kas" })).toHaveAttribute("href", `/explore/${fund.id}`);
    await pick(user, "Tanggal;Nama instrumen;Harga per unit");
    await onStep("Cocokkan kolom");
    expect(screen.queryByRole("combobox", { name: /instrumen/ })).toBeNull();
    await user.type(screen.getByLabelText("Sumber harga"), "Situs manajer");
    await choose(user, "Format tanggal", /^Hari\/bulan\/tahun/);
    await check(user);
    await onStep("Periksa hasil");
    expect(state.previewed).toMatchObject([{ instrumentId: fund.id, format: { columns: { date: "Tanggal", unitPrice: "Harga per unit" } } }]);
    expect(state.previewed[0]!.format.columns).not.toHaveProperty("instrumentName");
  });

  it("names everything that is missing before the file is sent", async () => {
    const { user, container } = open();
    await pick(user, "Kapan;Apa;Berapa");
    await onStep("Cocokkan kolom");
    await check(user);
    expect(await screen.findByText("Pilih kolom untuk Harga/NAB.")).toBeInTheDocument();
    expect(screen.getByText("Pilih kolom untuk kode atau nama instrumen.")).toBeInTheDocument();
    expect(screen.getByText("Pilih format tanggal di file ini.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Sumber harga")).toHaveFocus());
    expect(requests.sent).toEqual([]);
    await expectNoAxeViolations(container);
  });

  it("shows what the API finds wrong with a column and with the file", async () => {
    const problems = [{ path: ["body", "format", "columns", "unitPrice"], code: "custom", message: "Kolom ini tidak ada di file." }];
    const { user } = open("", { fileProblems: () => problems });
    await pick(user, "Tanggal;Nama instrumen;Harga per unit");
    await onStep("Cocokkan kolom");
    await user.type(screen.getByLabelText("Sumber harga"), "Situs manajer");
    await choose(user, "Format tanggal", /^Hari\/bulan\/tahun/);
    await check(user);
    expect(await screen.findByText("Kolom ini tidak ada di file.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Harga/NAB" })).toHaveFocus());
    problems.splice(0, 1, { path: ["body", "content"], code: "custom", message: "File ini punya terlalu banyak baris." });
    await check(user);
    expect(await screen.findByText("File ini punya terlalu banyak baris.")).toBeInTheDocument();
  });

  it("goes back without losing the choices", async () => {
    const { user } = open();
    await review(user);
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await onStep("Cocokkan kolom");
    expect(screen.getByLabelText("Sumber harga")).toHaveValue("Situs manajer");
    expect(screen.getByRole("combobox", { name: "Format tanggal" })).toHaveTextContent(/^Hari\/bulan\/tahun/);
  });
});

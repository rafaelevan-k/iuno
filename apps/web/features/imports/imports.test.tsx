import type { ImportBatch } from "@iuno/contracts";
import { IMPORT_FIELD_LABELS } from "@iuno/domain/imports";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { expectNoAxeViolations } from "@/test/axe";
import { importHandlers } from "@/test/import-handlers";
import { problem } from "@/test/problems";
import { renderPage } from "@/test/render";
import { choose } from "@/test/render-portfolio";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import * as files from "./files";
import { Imports } from "./imports";

const requests = recordRequests();
const HEADER = "Tanggal;Jenis;Nama instrumen;Kode instrumen;Kelas aset;Penerbit/manajer;Unit;Harga per unit;Nominal;Biaya;Pajak;Catatan;Referensi";
const DEPOSIT = "01/08/2026;Setoran;;;;;;;1.000.000;;;Gaji;";
const BUY = "02/08/2026;Beli;Saham Contoh;CNTH;Saham;;100;5.000;;750;;;";
const BROKEN = "31/02/2026;Hadiah;;;;;;;5;;;;";
const recorded = { id: "00000000-0000-4000-8000-000000000031", type: "cash_deposit", instrumentId: null, occurredAt: "2026-08-01T05:00:00.000Z", quantity: null, grossAmount: "1000000", externalReference: null } as const;
const csv = (name: string, ...lines: string[]) => new File([[HEADER, ...lines].join("\r\n")], name, { type: "text/csv" });
const committed: ImportBatch = {
  id: "00000000-0000-4000-8000-000000000041", fileName: "riwayat-lama.csv", status: "committed", format: { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: { date: "Tanggal" } },
  counts: { total: 3, valid: 3, duplicate: 0, error: 0 }, importedCount: 3, createdAt: "2026-12-01T03:00:00.000Z", expiresAt: null, committedAt: "2026-12-01T03:05:00.000Z", rolledBackAt: null,
};

function open(options?: Parameters<typeof importHandlers>[0]) {
  const api = importHandlers(options);
  server.use(...api.handlers);
  // `applyAccept` off: a person can also choose "all files".
  return { user: userEvent.setup({ applyAccept: false }), state: api.state, ...renderPage(<><Imports /><Toaster /></>) };
}
type User = ReturnType<typeof open>["user"];
const pick = (user: User, file: File) => user.upload(screen.getByLabelText("Pilih file CSV"), file);
const onStep = (name: string) => waitFor(() => expect(screen.getByRole("heading", { level: 3, name })).toHaveFocus());
const check = (user: User) => user.click(screen.getByRole("button", { name: "Periksa file" }));

async function review(user: User, ...lines: string[]) {
  await pick(user, csv("riwayat.csv", ...lines));
  await onStep("Cocokkan kolom");
  await choose(user, "Format tanggal", /^Hari\/bulan\/tahun/);
  await check(user);
  await onStep("Periksa hasil");
  return within(await screen.findByRole("table", { name: "Isi file" }));
}
const save = () => screen.getByRole("button", { name: "Simpan ke ledger" });
const changes = () => requests.sent.map(({ method, path }) => `${method} ${path}`);

afterEach(() => { act(() => { toast.dismiss(); }); vi.restoreAllMocks(); });

describe("choosing a file", () => {
  it("offers the template and has no accessibility problems", async () => {
    const { container } = open();
    expect(screen.getByRole("link", { name: "Unduh template" })).toHaveAttribute("href", "/api/v1/imports/transactions/template");
    expect(await screen.findByText("Belum ada impor")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it.each([
    ["a spreadsheet", new File(["PK\u0003\u0004\0\0"], "riwayat.xlsx"), /bukan file CSV/],
    ["an empty file", new File(["  \n"], "kosong.csv"), /kosong/],
    ["a file over 2 MB", new File(["x".repeat(2 * 1_024 * 1_024 + 1)], "besar.csv"), /lebih dari 2 MB/],
    ["a text without columns", new File(["halo\nsemua"], "catatan.txt"), /Judul kolomnya tidak ditemukan/],
  ])("explains why %s cannot be used", async (_name, file, message) => {
    const { user } = open();
    await pick(user, file);
    expect(await screen.findByText(message)).toHaveAttribute("role", "alert");
    expect(screen.getByLabelText("Pilih file CSV")).toBeInvalid();
    expect(changes()).toEqual([]);
    // Choosing a good one afterwards works.
    await pick(user, csv("riwayat.csv", DEPOSIT));
    await onStep("Cocokkan kolom");
  });

  it.each([
    ["the old Windows encoding", new Uint8Array([...HEADER, "\n", ..."01/08/2026;Setoran;;;;;;;5;;;Caf"].map((letter) => letter.charCodeAt(0)).concat(0xe9))],
    ["UTF-16", new Uint8Array([0xff, 0xfe, ...[...`${HEADER}\n01/08/2026;Setoran;;;;;;;5;;;Café`].flatMap((letter) => [letter.charCodeAt(0) & 0xff, letter.charCodeAt(0) >> 8])])],
  ])("reads %s", async (_name, bytes) => {
    const opened = await files.openCsvFile(new File([bytes], "a.csv"));
    expect(opened).toMatchObject({ content: expect.stringContaining("Café"), delimiter: ";" });
  });
});

describe("matching columns", () => {
  it("never guesses the date format, and says so before sending anything", async () => {
    const { user, container } = open();
    await pick(user, csv("riwayat.csv", DEPOSIT));
    await onStep("Cocokkan kolom");
    expect(screen.getByRole("combobox", { name: /^Nominal/ })).toHaveTextContent("Nominal");
    expect(screen.getByText("Contoh: 01/08/2026", { exact: false, selector: "[id*='hint']:not(fieldset *)" })).toBeInTheDocument();
    await expectNoAxeViolations(container);
    await check(user);
    expect(screen.getByText("Pilih format tanggal di file ini.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Format tanggal" })).toHaveFocus());
    expect(changes()).toEqual([]);
  });

  it("shows which column is missing next to its field", async () => {
    const { user } = open();
    await pick(user, new File(["Kapan;Jenis;Nominal\n01/08/2026;Setoran;5"], "bank.csv"));
    await onStep("Cocokkan kolom");
    await choose(user, "Format tanggal", /^Hari/);
    await check(user);
    const date = screen.getByRole("combobox", { name: "Tanggal" });
    expect(date).toBeInvalid();
    expect(date).toHaveAccessibleDescription(expect.stringContaining("Pilih kolom untuk Tanggal."));
    expect(changes()).toEqual([]);

    await choose(user, "Tanggal", "Kapan");
    expect(date).toBeValid();
    await check(user);
    await onStep("Periksa hasil");
    expect(requests.sent[0]?.body).toMatchObject({ fileName: "bank.csv", format: { delimiter: ";", dateFormat: "DD/MM/YYYY", numberFormat: "id", columns: { date: "Kapan", type: "Jenis", grossAmount: "Nominal" } } });
  });

  it("saves a format under a name, uses it again, and deletes it", async () => {
    const { user, state } = open();
    await pick(user, new File(["Kapan;Jenis;Nominal\n08/01/2026;Setoran;5"], "bank.csv"));
    await onStep("Cocokkan kolom");
    await choose(user, "Format tanggal", /^Bulan/);
    await choose(user, "Tanggal", "Kapan");
    await user.type(screen.getByLabelText(/Simpan format ini dengan nama/), "Bank Contoh");
    await check(user);
    await onStep("Periksa hasil");
    await waitFor(() => expect(state.mappings).toMatchObject([{ source: "Bank Contoh", format: { dateFormat: "MM/DD/YYYY" } }]));

    // Another file of the same source, which lacks one of the columns.
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await user.click(screen.getByRole("button", { name: "Kembali" }));
    await pick(user, new File(["Kapan;Jenis;Total\n09/01/2026;Setoran;5"], "bank-2.csv"));
    await onStep("Cocokkan kolom");
    await choose(user, /Pakai format tersimpan/, "Bank Contoh");
    expect(screen.getByRole("combobox", { name: "Format tanggal" })).toHaveTextContent("Bulan/hari/tahun");
    expect(screen.getByRole("combobox", { name: "Tanggal" })).toHaveTextContent("Kapan");
    expect(screen.getByRole("combobox", { name: /^Nominal/ })).toHaveTextContent("Tidak ada di file");

    await user.click(screen.getByRole("button", { name: "Hapus format ini" }));
    await waitFor(() => expect(screen.queryByRole("combobox", { name: /Pakai format tersimpan/ })).toBeNull());
    expect(state.mappings).toEqual([]);
  });
});

describe("reviewing and saving", () => {
  it("saves the valid rows, without the suspected duplicate", async () => {
    const { user, container } = open({ ledger: [recorded] });
    const table = await review(user, DEPOSIT, BUY, BROKEN);
    expect(screen.getByText(/^1 dari 3 baris di riwayat\.csv siap disimpan\. 1 diduga sudah tercatat/)).toBeInTheDocument();
    expect(table.getByRole("checkbox", { name: /Setoran kas/ })).not.toBeChecked();
    expect(table.getByText("Sama dengan transaksi yang sudah tercatat.")).toBeInTheDocument();
    expect(table.getByRole("checkbox", { name: /Saham Contoh/ })).toBeChecked();
    expect(table.getByText("Nominal dihitung dari isian lain.")).toBeInTheDocument();
    expect(table.getByText(/instrumen baru/)).toBeInTheDocument();
    expect(table.getAllByRole("checkbox")).toHaveLength(2);
    expect(table.getByText(/Tidak terbaca/)).toBeInTheDocument();
    await expectNoAxeViolations(container);

    expect(screen.getByText("1 transaksi dipilih")).toHaveAttribute("role", "status");
    await user.click(save());
    await onStep("Selesai");
    expect(screen.getByText("1 transaksi disimpan")).toBeInTheDocument();
    expect(requests.sent.at(-1)?.body).toMatchObject({ skipRows: [], includeDuplicates: [] });
    expect(await screen.findByRole("button", { name: "Batalkan impor riwayat.csv" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lihat transaksi" })).toHaveAttribute("href", "/portfolio?tab=transactions");
  });

  it("sends the rows that were left out and the duplicates that were added", async () => {
    const { user } = open({ ledger: [recorded] });
    const table = await review(user, DEPOSIT, BUY, "05/08/2026;Setoran;;;;;;;7;;;;");
    await user.click(table.getByRole("checkbox", { name: /Saham Contoh/ }));
    await user.click(table.getByRole("checkbox", { name: "2. Setoran kas" }));
    expect(screen.getByText("2 transaksi dipilih")).toBeInTheDocument();
    // The choice survives a filter that hides the row.
    await user.click(screen.getByRole("button", { name: "Dugaan duplikat (1)" }));
    await waitFor(() => expect(table.getAllByRole("checkbox")).toHaveLength(1));
    expect(table.getByRole("checkbox")).toBeChecked();
    await user.click(save());
    await onStep("Selesai");
    expect(requests.sent.at(-1)?.body).toMatchObject({ skipRows: [3], includeDuplicates: [2] });
  });

  it("cannot save a file in which every row is wrong, and offers those rows to correct", async () => {
    const saved = vi.spyOn(files, "saveCsv").mockImplementation(() => undefined);
    const { user } = open();
    const table = await review(user, BROKEN, "01/08/2026;Setoran;;;;;;;dua;;;;");
    expect(screen.getByText(/^Tidak ada baris di riwayat\.csv yang bisa disimpan/)).toBeInTheDocument();
    expect(table.queryByRole("checkbox")).toBeNull();
    expect(save()).toBeDisabled();
    expect(screen.getByText("Belum ada baris yang dipilih")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unduh baris bermasalah" }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    const [name, content] = saved.mock.calls[0] ?? [];
    expect(name).toBe("bermasalah-riwayat.csv");
    const lines = content?.trimEnd().split("\r\n") ?? [];
    expect(lines[0]).toBe(`${Object.values(IMPORT_FIELD_LABELS).join(";")};Alasan`);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^31\/02\/2026;Hadiah;;;;;;;5;;;;;.*31\/02\/2026/);
  });

  it("loads long files in parts and keeps counting all of them", async () => {
    const { user } = open();
    const table = await review(user, ...Array.from({ length: 60 }, (_, index) => `01/08/2026;Setoran;;;;;;;${index + 1};;;;`));
    expect(table.getAllByRole("checkbox")).toHaveLength(50);
    expect(screen.getByText("60 transaksi dipilih")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Muat baris berikutnya" }));
    await waitFor(() => expect(table.getAllByRole("checkbox")).toHaveLength(60));
  });

  it("names the rows that no longer fit, and checks the file again on request", async () => {
    const { user } = open();
    await review(user, DEPOSIT, BUY);
    server.use(http.post("*/v1/imports/transactions/commit", ({ request }) => problem(request, 409, "PORTFOLIO_CONFLICT", "Sebagian baris tidak bisa disimpan.", { errors: [{ path: ["body", "rows", 2], code: "custom", message: "Transaksi yang sama sudah tercatat." }] }), { once: true }));
    await user.click(save());
    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByText("Baris 2: Transaksi yang sama sudah tercatat.")).toBeInTheDocument();
    await user.click(alert.getByRole("button", { name: "Periksa ulang file" }));
    await waitFor(() => expect(screen.queryByText(/Baris 2:/)).toBeNull());
    expect(changes().filter((path) => path.endsWith("/preview"))).toHaveLength(2);
    await user.click(save());
    await onStep("Selesai");
  });

  it("sends the same key when saving is tried again after the connection dropped", async () => {
    const { user } = open();
    const table = await review(user, DEPOSIT, BUY);
    server.use(http.post("*/v1/imports/transactions/commit", () => Response.error(), { once: true }));
    await user.click(save());
    expect(await screen.findByText(/belum dapat dijangkau/)).toHaveAttribute("role", "alert");
    await user.click(save());
    await onStep("Selesai");
    const [first, second] = requests.sent.filter(({ path }) => path.endsWith("/commit"));
    expect(second?.key).toBe(first?.key);
    expect(table).toBeDefined();
  });

  it("offers to check again when the preview has expired", async () => {
    const { user, state } = open();
    await review(user, DEPOSIT);
    state.previews.clear();
    await user.click(save());
    const alert = within(await screen.findByRole("alert"));
    expect(alert.getByText(/lewat 24 jam/)).toBeInTheDocument();
    await user.click(alert.getByRole("button", { name: "Periksa ulang file" }));
    await waitFor(() => expect(screen.queryByText(/lewat 24 jam/)).toBeNull());
    await user.click(save());
    await onStep("Selesai");
  });
});

describe("the history", () => {
  const cancel = async (user: User) => {
    await user.click(await screen.findByRole("button", { name: "Batalkan impor riwayat-lama.csv" }));
    return within(screen.getByRole("dialog"));
  };

  it("takes an import back after a confirmation", async () => {
    const { user } = open({ history: [committed] });
    const dialog = await cancel(user);
    expect(dialog.getByText(/^3 transaksi dari riwayat-lama\.csv tidak lagi dihitung/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Ya, batalkan impor" }));
    expect(await screen.findByText("Dibatalkan")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Riwayat impor" })).toHaveFocus());
    expect(screen.queryByRole("button", { name: /^Batalkan impor/ })).toBeNull();
  });

  it("explains what keeps an import from being taken back", async () => {
    const { user } = open({ history: [committed] });
    server.use(http.post("*/v1/imports/:id/rollback", ({ request }) => problem(request, 409, "PORTFOLIO_CONFLICT", "Impor ini tidak bisa dibatalkan karena transaksi lain bergantung padanya.", { errors: [{ path: ["transactions", recorded.id], code: "needed_later", message: "Saham Contoh, 9 Agustus 2026: penjualan ini memakai unit dari impor." }] })));
    const dialog = await cancel(user);
    await user.click(dialog.getByRole("button", { name: "Ya, batalkan impor" }));
    const alert = within(await dialog.findByRole("alert"));
    expect(alert.getByText(/bergantung padanya/)).toBeInTheDocument();
    expect(alert.getByText(/penjualan ini memakai unit dari impor/)).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
    await user.click(dialog.getByRole("button", { name: "Kembali" }));
    expect(screen.getByRole("button", { name: "Batalkan impor riwayat-lama.csv" })).toBeInTheDocument();
  });

  it("can be loaded again after a failure", async () => {
    server.use(http.get("*/v1/imports", () => Response.error()));
    const api = importHandlers({ history: [committed] });
    const user = userEvent.setup();
    renderPage(<Imports />);
    expect(await screen.findByText("Riwayat impor belum dapat dimuat")).toBeInTheDocument();
    server.use(...api.handlers);
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("button", { name: "Batalkan impor riwayat-lama.csv" })).toBeInTheDocument();
  });
});

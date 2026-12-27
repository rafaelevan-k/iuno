import { DATA_EXPORT_VERSION, MAX_IMPORT_BYTES, type DataExportFile } from "@iuno/contracts";
import type { ExportedEntity, PortfolioTransactionRow } from "@iuno/db";
import { createCsvFile, createTransactionFiles, writeDecimal, type ExportedTransaction } from "@iuno/domain/imports";

/** By their path in the archive. */
export type ExportFiles = Record<string, string>;

type Catalog = Parameters<typeof createTransactionFiles>[1];

/** What an import can hold; amounts in another currency would be read as rupiah. */
const isImportable = ({ currency }: PortfolioTransactionRow) => currency === "IDR";

function toCell(value: unknown, isDecimal: boolean): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (isDecimal || typeof value === "number") return writeDecimal(String(value));
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const describe = (exportedAt: Date, importFiles: readonly string[], leftOut: number) => `EKSPOR DATA IUNO
Dibuat ${exportedAt.toISOString()} (UTC)

ISI

iuno-ekspor.json
  Semua data dalam satu file. "schemaVersion" adalah versi susunannya.
  Angka uang, unit, dan harga ditulis sebagai teks supaya tidak ada angka yang hilang.

csv/
  Data yang sama, satu file per jenis, untuk dibuka di aplikasi lembar kerja.
  Kolom dipisah titik koma dan desimalnya memakai koma. Isian yang bertingkat ditulis sebagai JSON.
  Teks yang diawali tanda seperti = + - @ diberi satu tanda petik (') di depannya,
  supaya tidak dijalankan sebagai rumus.

Semua waktu di kedua tempat itu memakai UTC, dengan akhiran Z.

impor/
${importFiles.length === 0 ? "  Kosong, karena belum ada transaksi." : `  Transaksi yang berlaku, siap diimpor lagi ke Iuno lewat Portofolio > Impor.
  Pilih format tanggal DD/MM/YYYY dan format angka Indonesia. Waktunya WIB.${importFiles.length > 1 ? `
  Impor satu per satu mulai dari ${importFiles[0]}, karena penjualan memerlukan pembelian sebelumnya.` : ""}
  Transaksi yang dibatalkan tidak ikut. Tautan ke tujuan dan rekomendasi hanya ada di file JSON.
  Stock split dan aksi korporasi lain juga tidak ikut, karena bagian dari katalog. Kalau kamu pindah
  ke Iuno yang katalognya kosong: impor dulu, catat aksi korporasinya (lihat csv/corporate_actions.csv),
  lalu impor file yang sama sekali lagi. Baris yang sudah masuk dikenali sebagai duplikat.`}${leftOut === 0 ? "" : `
  ${leftOut} transaksi yang bukan rupiah tidak ada di sini karena tidak bisa diimpor. Semuanya ada di file JSON.`}

YANG TIDAK IKUT

- Rahasia untuk masuk: kata sandi, passkey, kode cadangan, token, dan kunci notifikasi perangkat.
- Harga dari penyedia data, karena bukan milikmu. Harga yang kamu ketik atau impor sendiri ikut.
- Catatan kerja server, seperti antrean pekerjaan dan ekspor ini sendiri.

File ini tidak terkunci. Isinya termasuk jurnal, keputusan, dan percakapanmu dengan asisten,
jadi simpan di tempat yang aman.
`;

/** Everything that goes into the archive. The texts in `entities` have to be readable already. */
export function createExportFiles({ entities, ledger, catalog, exportedAt }: {
  entities: readonly ExportedEntity[];
  /** The entries that count, the oldest first. */
  ledger: readonly PortfolioTransactionRow[];
  catalog: Catalog;
  exportedAt: Date;
}): ExportFiles {
  const content: DataExportFile = {
    format: "iuno-export",
    schemaVersion: DATA_EXPORT_VERSION,
    exportedAt: exportedAt.toISOString(),
    data: Object.fromEntries(entities.map(({ name, rows }) => [name, [...rows]])),
  };
  const importable = ledger.filter(isImportable);
  const transactions = createTransactionFiles(
    importable.map((row) => ({ ...row, notes: typeof row.metadata.notes === "string" ? row.metadata.notes : null }) as ExportedTransaction),
    catalog,
    { maxBytes: MAX_IMPORT_BYTES, sizeOf: (text) => Buffer.byteLength(text) },
  );
  const importFiles = transactions.map((_file, index) => transactions.length === 1 ? "impor/transaksi.csv" : `impor/transaksi-${index + 1}.csv`);
  return {
    "BACA-SAYA.txt": describe(exportedAt, importFiles, ledger.length - importable.length),
    "iuno-ekspor.json": JSON.stringify(content, null, 2),
    ...Object.fromEntries(importFiles.map((path, index) => [path, transactions[index] ?? ""])),
    ...Object.fromEntries(entities.map(({ name, columns, rows }) => [
      `csv/${name}.csv`,
      createCsvFile(columns.map((column) => column.name), rows.map((row) => columns.map((column) => toCell(row[column.name], column.isDecimal)))),
    ])),
  };
}

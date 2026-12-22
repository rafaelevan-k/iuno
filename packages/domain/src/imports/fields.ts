import { wordsOf } from "../portfolio/instrument-identity.js";
import { formatCsv } from "./csv.js";

/** What a column of a file can hold, in the order of the template. */
export const IMPORT_FIELDS = [
  "date",
  "type",
  "instrumentName",
  "instrumentSymbol",
  "assetClass",
  "issuer",
  "quantity",
  "unitPrice",
  "grossAmount",
  "feeAmount",
  "taxAmount",
  "notes",
  "externalReference",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** The header of the column that holds each field. */
export type ImportColumns = Partial<Record<ImportField, string>>;

export const IMPORT_FIELD_LABELS: Readonly<Record<ImportField, string>> = {
  date: "Tanggal",
  type: "Jenis",
  instrumentName: "Nama instrumen",
  instrumentSymbol: "Kode instrumen",
  assetClass: "Kelas aset",
  issuer: "Penerbit/manajer",
  quantity: "Unit",
  unitPrice: "Harga per unit",
  grossAmount: "Nominal",
  feeAmount: "Biaya",
  taxAmount: "Pajak",
  notes: "Catatan",
  externalReference: "Referensi",
};

const OTHER_HEADERS: Readonly<Record<ImportField, readonly string[]>> = {
  date: ["tanggal transaksi", "tgl", "tgl transaksi", "date", "transaction date", "trade date"],
  type: ["jenis transaksi", "tipe", "tipe transaksi", "transaksi", "type", "transaction type", "side"],
  instrumentName: ["instrumen", "nama produk", "produk", "nama reksa dana", "nama saham", "instrument", "instrument name", "product", "product name", "fund name", "security name", "name"],
  instrumentSymbol: ["kode", "kode saham", "kode efek", "kode produk", "simbol", "symbol", "ticker", "code", "stock", "stock code"],
  assetClass: ["jenis aset", "jenis produk", "asset class", "asset type"],
  issuer: ["penerbit", "manajer investasi", "issuer", "fund manager", "investment manager"],
  quantity: ["jumlah unit", "jumlah lembar", "lembar", "volume", "quantity", "qty", "units", "shares"],
  unitPrice: ["harga", "harga unit", "nab", "nab unit", "nab per unit", "nav", "price", "unit price", "nav per unit"],
  grossAmount: ["nilai", "nilai transaksi", "jumlah", "jumlah nominal", "total", "amount", "gross amount", "value"],
  feeAmount: ["biaya transaksi", "komisi", "fee", "fees", "commission"],
  taxAmount: ["pph", "tax", "taxes"],
  notes: ["keterangan", "deskripsi", "notes", "note", "description", "remark", "remarks"],
  externalReference: ["no referensi", "nomor referensi", "no transaksi", "nomor transaksi", "id transaksi", "reference", "reference number", "order id", "transaction id"],
};

/** Letters and digits only, so spelling differences in headers and values do not matter. */
export const toWords = (text: string): string => wordsOf(text).join(" ");

/** The headers that say clearly what they hold; the user decides about the rest. */
export function suggestColumns(headers: readonly string[]): ImportColumns {
  const columns: ImportColumns = {};
  const used = new Set<string>();
  // Every exact label goes first, so "Jumlah" cannot take the place of "Nominal".
  for (const namesOf of [(field: ImportField) => [IMPORT_FIELD_LABELS[field]], (field: ImportField) => OTHER_HEADERS[field]]) {
    for (const field of IMPORT_FIELDS) {
      if (columns[field] !== undefined) continue;
      const names = namesOf(field).map(toWords);
      const header = names.map((name) => headers.find((candidate) => !used.has(candidate) && toWords(candidate) === name)).find(Boolean);
      if (header === undefined) continue;
      columns[field] = header;
      used.add(header);
    }
  }
  return columns;
}

/**
 * An empty file to fill in. The hint makes Excel split the columns whatever
 * the regional settings of the computer are.
 */
export const createImportTemplate = (): string =>
  `sep=;\r\n${formatCsv([IMPORT_FIELDS.map((field) => IMPORT_FIELD_LABELS[field])], ";")}`;

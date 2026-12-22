import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "../portfolio/unit-price.js";
import { detectDelimiter, formatCsv, isDelimiterHint, parseCsv, UnclosedQuoteError, type CsvDelimiter, type CsvRow } from "./csv.js";
import { IMPORT_FIELD_LABELS, IMPORT_FIELDS, type ImportColumns, type ImportField } from "./fields.js";
import {
  readAssetClass,
  readDate,
  readNumber,
  readTransactionType,
  type DateFormat,
  type ImportAssetClass,
  type ImportTransactionType,
  type NumberFormat,
  type Read,
} from "./values.js";

export const MAX_IMPORT_ROWS = 5_000;
const MAX_NOTES = 500;
const MAX_NAME = 160;
const MAX_SYMBOL = 32;

export type ImportFormat = Readonly<{
  /** Found by looking at the header when it is left out. */
  delimiter?: CsvDelimiter | undefined;
  numberFormat: NumberFormat;
  dateFormat: DateFormat;
  columns: ImportColumns;
}>;

export type ImportIssue = Readonly<{ field: ImportField | null; message: string }>;

export type ImportInstrument = Readonly<{
  /** Null as long as Iuno does not have it. */
  id: string | null;
  name: string | null;
  symbol: string | null;
  assetClass: ImportAssetClass | null;
  issuer: string | null;
}>;

/** Amounts are plain decimal strings; null means that the file does not say. */
export type ImportTransaction = Readonly<{
  type: ImportTransactionType;
  occurredAt: string;
  hasTime: boolean;
  instrument: ImportInstrument | null;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string | null;
  /** The one of the three figures that Iuno worked out from the others. */
  calculated: "quantity" | "unitPrice" | "grossAmount" | null;
  feeAmount: string;
  taxAmount: string;
  notes: string | null;
  externalReference: string | null;
}>;

/** `transaction` is null when a cell could not be read. */
export type ImportRow = Readonly<{ rowNumber: number; transaction: ImportTransaction | null; issues: readonly ImportIssue[] }>;

export type ImportFileResult =
  | Readonly<{ problems?: never; delimiter: CsvDelimiter; rows: readonly ImportRow[] }>
  /** Something about the whole file, or about the column of a field. */
  | Readonly<{ problems: readonly ImportIssue[] }>;

const refuse = (message: string, field: ImportField | null = null): ImportFileResult => ({ problems: [{ field, message }] });

/** Where each field is found, or what is wrong with the chosen columns. */
function locateColumns(headers: readonly string[], columns: ImportColumns): { problems: ImportIssue[]; places: Map<ImportField, number> } {
  const problems: ImportIssue[] = [];
  const places = new Map<ImportField, number>();
  for (const field of IMPORT_FIELDS) {
    const wanted = columns[field]?.trim();
    if (wanted === undefined) continue;
    const found = headers.flatMap((header, index) => header.toLowerCase() === wanted.toLowerCase() ? [index] : []);
    if (found.length !== 1) problems.push({ field, message: found.length === 0 ? `Kolom "${wanted}" tidak ada di file.` : `File punya ${found.length} kolom bernama "${wanted}". Beri nama yang berbeda.` });
    else if ([...places.values()].includes(found[0] as number)) problems.push({ field, message: `Kolom "${wanted}" dipakai untuk dua isian.` });
    else places.set(field, found[0] as number);
  }
  for (const field of ["date", "type"] as const) {
    if (columns[field] === undefined) problems.push({ field, message: `Pilih kolom untuk ${IMPORT_FIELD_LABELS[field]}.` });
  }
  if (columns.grossAmount === undefined && (columns.quantity === undefined || columns.unitPrice === undefined)) {
    problems.push({ field: "grossAmount", message: "Pilih kolom untuk Nominal, atau untuk Unit dan Harga per unit." });
  }
  return { problems, places };
}

function readRow({ rowNumber, cells }: CsvRow, places: ReadonlyMap<ImportField, number>, width: number, format: ImportFormat): ImportRow {
  const issues: ImportIssue[] = [];
  // Usually a decimal comma in a file that also separates its columns with commas.
  if (cells.slice(width).some((cell) => cell !== "")) {
    return { rowNumber, transaction: null, issues: [{ field: null, message: `Baris ini punya ${cells.length} kolom, padahal judulnya ${width}. Periksa pemisah kolom dan tanda koma di dalam isian.` }] };
  }
  const textOf = (field: ImportField) => cells[places.get(field) ?? -1] ?? "";
  function read<Value>(field: ImportField, reader: (text: string) => Read<Value>): Value | null {
    const text = textOf(field);
    if (text === "") return null;
    const result = reader(text);
    if (result.problem === undefined) return result.value;
    issues.push({ field, message: result.problem });
    return null;
  }
  const required = <Value>(field: ImportField, reader: (text: string) => Read<Value>) => {
    if (textOf(field) === "") issues.push({ field, message: `${IMPORT_FIELD_LABELS[field]} kosong.` });
    return read(field, reader);
  };
  const limited = (maximum: number) => (text: string): Read<string> =>
    text.length > maximum ? { problem: `Paling banyak ${maximum} huruf.` } : { value: text };
  const amount = (field: ImportField, digits: number) => read(field, (text) => readNumber(text, format.numberFormat, digits));

  const moment = required("date", (text) => readDate(text, format.dateFormat));
  const type = required("type", readTransactionType);
  const name = read("instrumentName", limited(MAX_NAME));
  const symbol = read("instrumentSymbol", limited(MAX_SYMBOL));
  const assetClass = read("assetClass", readAssetClass);
  const issuer = read("issuer", limited(MAX_NAME));
  const figures = {
    quantity: amount("quantity", QUANTITY_FRACTION_DIGITS),
    unitPrice: amount("unitPrice", UNIT_PRICE_FRACTION_DIGITS),
    grossAmount: amount("grossAmount", MONEY_FRACTION_DIGITS),
  };
  const [feeAmount, taxAmount] = [amount("feeAmount", MONEY_FRACTION_DIGITS) ?? "0", amount("taxAmount", MONEY_FRACTION_DIGITS) ?? "0"];
  const notes = read("notes", limited(MAX_NOTES));
  const externalReference = read("externalReference", limited(MAX_NAME));
  if (issues.length > 0 || moment === null || type === null) return { rowNumber, transaction: null, issues };
  return {
    rowNumber,
    issues,
    transaction: {
      type,
      ...moment,
      instrument: name === null && symbol === null ? null : { id: null, name, symbol, assetClass, issuer },
      ...figures,
      calculated: null,
      feeAmount,
      taxAmount,
      notes,
      externalReference,
    },
  };
}

/** Reads every row of a file. Whether the rows fit the ledger is up to `planImport`. */
export function readImportFile(text: string, format: ImportFormat): ImportFileResult {
  // Spreadsheets and PDFs are full of these; no CSV has them.
  if (text.includes("\0") || text.startsWith("PK\u0003") || text.startsWith("%PDF")) return refuse("Ini bukan file CSV. Simpan dulu lembar kerjanya sebagai CSV.");
  const delimiter = format.delimiter ?? detectDelimiter(text);
  let content: CsvRow[];
  try {
    content = parseCsv(text, delimiter);
  } catch (error) {
    if (error instanceof UnclosedQuoteError) return refuse(`Tanda kutip yang dibuka di baris ${error.rowNumber} tidak pernah ditutup.`);
    throw error;
  }
  if (content[0] !== undefined && isDelimiterHint(content[0])) content = content.slice(1);
  const [header, ...rows] = content;
  if (header === undefined) return refuse("File ini kosong.");
  const { problems, places } = locateColumns(header.cells, format.columns);
  if (problems.length > 0) return { problems };
  if (rows.length === 0) return refuse("File ini hanya berisi judul kolom, belum ada transaksi.");
  if (rows.length > MAX_IMPORT_ROWS) return refuse(`File ini punya ${rows.length} baris, paling banyak ${MAX_IMPORT_ROWS}. Pecah menjadi beberapa file.`);
  return { delimiter, rows: rows.map((row) => readRow(row, places, header.cells.length, format)) };
}

/** The headers of a file and its first rows, to choose the columns with. */
export function readImportHeader(text: string, delimiter: CsvDelimiter = detectDelimiter(text)): { delimiter: CsvDelimiter; headers: readonly string[]; samples: readonly (readonly string[])[] } | null {
  // A quote may be cut off here, which only matters once the whole file is read.
  const start = text.slice(0, 20_000);
  try {
    const rows = parseCsv(start, delimiter);
    const [header, ...samples] = rows[0] !== undefined && isDelimiterHint(rows[0]) ? rows.slice(1) : rows;
    return header === undefined ? null : { delimiter, headers: header.cells, samples: samples.slice(0, 5).map(({ cells }) => cells) };
  } catch (error) {
    if (error instanceof UnclosedQuoteError) return null;
    throw error;
  }
}

/** The given rows exactly as they were in the file, with the reason behind them, to correct and import again. */
export function createProblemFile(text: string, delimiter: CsvDelimiter, reasons: ReadonlyMap<number, string>): string {
  const content = parseCsv(text, delimiter);
  const [header, ...rows] = content[0] !== undefined && isDelimiterHint(content[0]) ? content.slice(1) : content;
  if (header === undefined) return "";
  const width = Math.max(header.cells.length, ...rows.flatMap(({ rowNumber, cells }) => reasons.has(rowNumber) ? [cells.length] : []));
  const padded = (cells: readonly string[]) => Array.from({ length: width }, (_, index) => cells[index] ?? "");
  return formatCsv([
    [...padded(header.cells), "Alasan"],
    ...rows.flatMap(({ rowNumber, cells }) => reasons.has(rowNumber) ? [[...padded(cells), reasons.get(rowNumber) ?? ""]] : []),
  ], delimiter);
}

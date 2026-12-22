import { detectDelimiter, isDelimiterHint, parseCsv, UnclosedQuoteError, type CsvDelimiter, type CsvRow } from "./csv.js";

export const MAX_IMPORT_ROWS = 5_000;

export type CsvTable =
  | Readonly<{ problem?: never; delimiter: CsvDelimiter; headers: readonly string[]; rows: readonly CsvRow[] }>
  | Readonly<{ problem: string }>;

/** Splits a file into its header and its rows, or tells why that is impossible. */
export function readCsvTable(text: string, chosen?: CsvDelimiter): CsvTable {
  // Spreadsheets and PDFs are full of these; no CSV has them.
  if (text.includes("\0") || text.startsWith("PK\u0003") || text.startsWith("%PDF")) return { problem: "Ini bukan file CSV. Simpan dulu lembar kerjanya sebagai CSV." };
  const delimiter = chosen ?? detectDelimiter(text);
  let content: CsvRow[];
  try {
    content = parseCsv(text, delimiter);
  } catch (error) {
    if (error instanceof UnclosedQuoteError) return { problem: `Tanda kutip yang dibuka di baris ${error.rowNumber} tidak pernah ditutup.` };
    throw error;
  }
  if (content[0] !== undefined && isDelimiterHint(content[0])) content = content.slice(1);
  const [header, ...rows] = content;
  if (header === undefined) return { problem: "File ini kosong." };
  if (rows.length > MAX_IMPORT_ROWS) return { problem: `File ini punya ${rows.length} baris, paling banyak ${MAX_IMPORT_ROWS}. Pecah menjadi beberapa file.` };
  return { delimiter, headers: header.cells, rows };
}

/** Where each field is found, or what is wrong with the chosen columns. */
export function locateColumns<Field extends string>(headers: readonly string[], columns: Readonly<Partial<Record<Field, string>>>, fields: readonly Field[]) {
  const problems: { field: Field; message: string }[] = [];
  const places = new Map<Field, number>();
  for (const field of fields) {
    const wanted = columns[field]?.trim();
    if (wanted === undefined) continue;
    const found = headers.flatMap((header, index) => header.toLowerCase() === wanted.toLowerCase() ? [index] : []);
    if (found.length !== 1) problems.push({ field, message: found.length === 0 ? `Kolom "${wanted}" tidak ada di file.` : `File punya ${found.length} kolom bernama "${wanted}". Beri nama yang berbeda.` });
    else if ([...places.values()].includes(found[0] as number)) problems.push({ field, message: `Kolom "${wanted}" dipakai untuk dua isian.` });
    else places.set(field, found[0] as number);
  }
  return { problems, places };
}

/** Usually a decimal comma in a file that also separates its columns with commas. */
export const findExtraCells = ({ cells }: CsvRow, width: number): string | null =>
  cells.slice(width).some((cell) => cell !== "")
    ? `Baris ini punya ${cells.length} kolom, padahal judulnya ${width}. Periksa pemisah kolom dan tanda koma di dalam isian.`
    : null;

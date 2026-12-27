export const CSV_DELIMITERS = [";", ",", "\t"] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];

export type CsvRow = Readonly<{
  /** As a spreadsheet counts them: the first row is 1, empty rows included. */
  rowNumber: number;
  cells: readonly string[];
}>;

/** A quoted cell that never ends, so everything after it was read as one cell. */
export class UnclosedQuoteError extends Error {
  constructor(readonly rowNumber: number) {
    super(`The quote that opens in row ${rowNumber} is never closed`);
    this.name = "UnclosedQuoteError";
  }
}

/** Reads CSV as spreadsheets write it. Rows without any content are left out. */
export function parseCsv(text: string, delimiter: CsvDelimiter): CsvRow[] {
  const rows: CsvRow[] = [];
  let rowNumber = 1;
  let cells: string[] = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    cells.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (cells.some((value) => value !== "")) rows.push({ rowNumber, cells });
    cells = [];
    rowNumber += 1;
  };

  for (let index = text.startsWith("\uFEFF") ? 1 : 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = false;
    } else if (character === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (character === delimiter) endCell();
    else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      endRow();
    } else cell += character;
  }
  if (quoted) throw new UnclosedQuoteError(rowNumber);
  if (cell !== "" || cells.length > 0) endRow();
  return rows;
}

/** Excel's own way to name the delimiter, which it hides from the user. */
export const isDelimiterHint = ({ cells: [first = "", ...rest] }: CsvRow): boolean =>
  /^sep=.?$/i.test(first) && rest.every((cell) => cell === "");

/** The delimiter that splits the header into the most cells. */
export function detectDelimiter(text: string): CsvDelimiter {
  const hint = /^\uFEFF?"?sep=([;,\t])/i.exec(text)?.[1];
  if (hint !== undefined) return hint as CsvDelimiter;
  const header = text.split(/[\r\n]+/).find((line) => line.trim() !== "")?.replace(/"[^"]*"/g, "") ?? "";
  const count = (delimiter: string) => header.split(delimiter).length;
  return CSV_DELIMITERS.reduce((best, delimiter) => count(delimiter) > count(best) ? delimiter : best);
}

const quote = (cell: string, delimiter: CsvDelimiter) =>
  cell.includes(delimiter) || /["\r\n]|^\s|\s$/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;

export const formatCsv = (rows: readonly (readonly string[])[], delimiter: CsvDelimiter): string =>
  rows.map((cells) => `${cells.map((cell) => quote(cell, delimiter)).join(delimiter)}\r\n`).join("");

/** What a spreadsheet takes for a formula, also behind spaces or in the wide form of the same characters. */
const FORMULA = /^[\s']*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/;
const PLAIN_NUMBER = /^-?\d+(?:[.,]\d+)?$/;

/** Makes a spreadsheet show a text that looks like a formula instead of working it out. */
export const guardCell = (cell: string): string => FORMULA.test(cell) && !PLAIN_NUMBER.test(cell) ? `'${cell}` : cell;

/** The text as it was before `guardCell`. */
export const unguardCell = (cell: string): string => cell.startsWith("'") && FORMULA.test(cell) ? cell.slice(1).trim() : cell;

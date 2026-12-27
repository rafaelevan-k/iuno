import { InstrumentIndex } from "../portfolio/instrument-identity.js";
import { formatCsv, guardCell } from "./csv.js";
import { IMPORT_FIELD_LABELS, IMPORT_FIELDS, type ImportField } from "./fields.js";
import type { ImportFormat } from "./rows.js";
import { MAX_IMPORT_ROWS } from "./table.js";
import { writeAssetClass, writeTransactionType, type ImportAssetClass, type ImportTransactionType } from "./values.js";

type Instrument = Readonly<{ id: string; name: string; symbol: string | null; assetClass: string; issuerOrManager: string }>;

/** An entry of the ledger that counts, with amounts as decimal strings. */
export type ExportedTransaction = Readonly<{
  id: string;
  type: ImportTransactionType;
  occurredAt: Date;
  instrument: Instrument | null;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
  notes: string | null;
  externalReference: string | null;
}>;

/** How to read the files of `createTransactionFiles`; these are the choices to make when importing them. */
export const EXPORT_FORMAT: ImportFormat = { delimiter: ";", numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: IMPORT_FIELD_LABELS };

/** Shows the letters outside ASCII in a spreadsheet, and splits the columns whatever its regional settings are. */
const FILE_START = "\uFEFFsep=;\r\n";
const JAKARTA_OFFSET_MS = 7 * 3_600_000;

/** With a decimal comma, and without the zeros that storage adds. */
export const writeDecimal = (value: string): string => (value.includes(".") ? value.replace(/\.?0+$/, "") : value).replace(".", ",");

function writeMoment(moment: Date): string {
  const [date = "", time = ""] = new Date(moment.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, -1).split("T");
  return `${date.split("-").reverse().join("/")} ${time.replace(/\.000$/, "")}`;
}

const isZero = (amount: string) => /^[0.]*$/.test(amount);
/** Their amount is the whole amount; a fee or a tax next to it changes nothing and is refused by an import. */
const WITHOUT_COSTS: ReadonlySet<ImportTransactionType> = new Set(["fee", "tax"]);
const CASH: ReadonlySet<ImportTransactionType> = new Set(["cash_deposit", "cash_withdrawal"]);

/** Names each instrument so that an import finds the same one again, also when two share a symbol or a name. */
function createNames(instruments: readonly Instrument[]): (instrument: Instrument) => { name: string; symbol: string | null } {
  const index = new InstrumentIndex(instruments);
  return ({ id, name, symbol }) => [{ name, symbol }, { name, symbol: null }].find((names) => index.find(names)?.id === id) ?? { name: `${name} (${id.slice(0, 8)})`, symbol: null };
}

/**
 * The ledger as files that can be imported again, in the order in which that has
 * to be done. `catalog` holds what an import knows already.
 */
export function createTransactionFiles(
  transactions: readonly ExportedTransaction[],
  catalog: readonly Instrument[],
  { maxBytes, sizeOf }: { maxBytes: number; sizeOf: (text: string) => number },
): string[] {
  const known = new Map([...catalog, ...transactions.flatMap(({ instrument }) => instrument ?? [])].map((instrument) => [instrument.id, instrument]));
  const namesOf = createNames([...known.values()]);
  const references = new Set<string>();
  const rows = transactions.map((transaction) => {
    const { id, type, occurredAt, quantity, unitPrice, grossAmount, feeAmount, taxAmount, notes, externalReference } = transaction;
    const instrument = CASH.has(type) ? null : transaction.instrument;
    const names = instrument && namesOf(instrument);
    const hasCosts = instrument !== null || !(CASH.has(type) || WITHOUT_COSTS.has(type));
    const amountOf = (amount: string) => hasCosts && !isZero(amount) ? writeDecimal(amount) : "";
    // Different references tell an import that two equal entries are not the same one.
    const reference = externalReference === null || references.has(externalReference) ? id : externalReference;
    references.add(reference);
    const cells: Record<ImportField, string> = {
      date: writeMoment(occurredAt),
      type: writeTransactionType(type),
      instrumentName: names?.name ?? "",
      instrumentSymbol: names?.symbol ?? "",
      assetClass: instrument === null ? "" : writeAssetClass(instrument.assetClass as ImportAssetClass),
      issuer: instrument?.issuerOrManager ?? "",
      quantity: quantity === null ? "" : writeDecimal(quantity),
      unitPrice: unitPrice === null ? "" : writeDecimal(unitPrice),
      grossAmount: writeDecimal(grossAmount),
      feeAmount: amountOf(feeAmount),
      taxAmount: amountOf(taxAmount),
      notes: notes ?? "",
      externalReference: reference,
    };
    return formatCsv([IMPORT_FIELDS.map((field) => guardCell(cells[field]))], ";");
  });

  const start = FILE_START + formatCsv([IMPORT_FIELDS.map((field) => IMPORT_FIELD_LABELS[field])], ";");
  const files: { text: string; bytes: number; rows: number }[] = [];
  for (const row of rows) {
    const bytes = sizeOf(row);
    let file = files.at(-1);
    if (file === undefined || file.rows === MAX_IMPORT_ROWS || file.bytes + bytes > maxBytes) files.push(file = { text: start, bytes: sizeOf(start), rows: 0 });
    file.text += row;
    file.bytes += bytes;
    file.rows += 1;
  }
  return files.map(({ text }) => text);
}

/** Any table for a spreadsheet. Nothing in it is taken for a formula. */
export const createCsvFile = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  FILE_START + formatCsv([header, ...rows].map((cells) => cells.map(guardCell)), ";");

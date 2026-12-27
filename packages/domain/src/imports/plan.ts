import { parseDecimal } from "../decimal/index.js";
import { InstrumentIndex } from "../portfolio/instrument-identity.js";
import { calculatedFigureDigits, calculateTradeFigure, type TradeFigures } from "../portfolio/trade-figures.js";
import { checkGrossAmount, MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS } from "../portfolio/unit-price.js";
import type { UnitAction } from "../portfolio/unit-actions.js";
import { findUncoveredSales, type UnitMovement } from "../portfolio/unit-sequence.js";
import type { ImportInstrument, ImportIssue, ImportRow, ImportTransaction } from "./rows.js";
import { jakartaDayOf, type ImportAssetClass, type ImportTransactionType } from "./values.js";

export type CatalogInstrument = Readonly<{ id: string; name: string; symbol: string | null; assetClass: string }>;

/** An active entry of the ledger. */
export type LedgerEntry = Readonly<{
  id: string;
  type: ImportTransactionType;
  instrumentId: string | null;
  occurredAt: string;
  quantity: string | null;
  grossAmount: string;
  externalReference: string | null;
}>;

export type DuplicateOf = Readonly<{ transactionId: string; rowNumber?: never } | { rowNumber: number; transactionId?: never }>;

export type PlannedInstrument = Readonly<{ id: string | null; name: string; symbol: string | null; assetClass: ImportAssetClass; issuer: string | null }>;
export type PlannedTransaction = Omit<ImportTransaction, "instrument" | "grossAmount"> & Readonly<{ instrument: PlannedInstrument | null; grossAmount: string }>;

export type PlannedRow = Readonly<{ rowNumber: number; issues: readonly ImportIssue[] }> & (
  | Readonly<{ status: "valid"; transaction: PlannedTransaction; duplicateOf: null }>
  | Readonly<{ status: "duplicate"; transaction: PlannedTransaction; duplicateOf: DuplicateOf }>
  | Readonly<{ status: "error"; transaction: PlannedTransaction | null; duplicateOf: null }>
);

const FUNDS: ReadonlySet<string> = new Set<ImportAssetClass>(["money_market_fund", "bond_fund", "equity_fund"]);
const SIDES: Partial<Record<ImportTransactionType, "buy" | "sell">> = { buy: "buy", subscription: "buy", sell: "sell", redemption: "sell" };
const CASH_TYPES: ReadonlySet<ImportTransactionType> = new Set(["cash_deposit", "cash_withdrawal"]);
const NEEDS_INSTRUMENT: ReadonlySet<ImportTransactionType> = new Set(["buy", "sell", "subscription", "redemption", "dividend", "coupon"]);

const isZero = (amount: string) => /^[0.]*$/.test(amount);
const micros = (quantity: string) => parseDecimal(quantity, QUANTITY_FRACTION_DIGITS);

/** The catalog, followed by what the file adds to it. */
class KnownInstruments {
  private readonly byId: ReadonlyMap<string, CatalogInstrument>;
  private readonly existing: InstrumentIndex<CatalogInstrument>;
  private readonly added = new InstrumentIndex<PlannedInstrument>();
  private readonly keys = new Map<PlannedInstrument, string>();

  constructor(catalog: readonly CatalogInstrument[]) {
    this.byId = new Map(catalog.map((instrument) => [instrument.id, instrument]));
    this.existing = new InstrumentIndex(catalog);
  }

  find(wanted: ImportInstrument): PlannedInstrument | undefined {
    const existing = this.byId.get(wanted.id ?? "") ?? this.existing.find(wanted);
    if (existing === undefined) return this.added.find(wanted);
    return { id: existing.id, name: existing.name, symbol: existing.symbol, assetClass: existing.assetClass as ImportAssetClass, issuer: null };
  }

  /** Rows that name an instrument completely make it known to the other rows. */
  add({ name, symbol, assetClass, issuer }: ImportInstrument) {
    const label = name ?? symbol ?? "";
    if (assetClass === null || label.length < 2) return;
    const instrument = { id: null, name: label, symbol, assetClass, issuer: issuer !== null && issuer.length < 2 ? null : issuer };
    this.added.add(instrument);
    this.keys.set(instrument, `new:${this.keys.size}`);
  }

  /** The same for every row about one instrument. */
  keyOf(instrument: PlannedInstrument): string {
    return instrument.id ?? this.keys.get(instrument) ?? "";
  }
}

/** Fills in the figure that is missing, and compares all three when they are there. */
function settleFigures(transaction: ImportTransaction, assetClass: string, issues: ImportIssue[]): Pick<ImportTransaction, keyof TradeFigures | "calculated"> {
  const { quantity, unitPrice, grossAmount, calculated } = transaction;
  const figures = { quantity, unitPrice, grossAmount };
  const missing = (Object.keys(figures) as (keyof TradeFigures)[]).filter((name) => figures[name] === null || (name === "quantity" && isZero(figures[name])));
  const first = missing[0];
  if (missing.length > 1 || first === undefined) {
    if (first !== undefined) issues.push({ field: first, message: "Isi paling sedikit dua dari Unit, Harga per unit, dan Nominal." });
    else {
      const check = checkGrossAmount(figures as TradeFigures);
      if (!check.matches) {
        const [whole = "", fraction] = [String(check.expectedGrossMinor / 100n), check.expectedGrossMinor % 100n];
        const expected = `Rp${whole.replace(/\B(?=(\d{3})+$)/g, ".")}${fraction === 0n ? "" : `,${String(fraction).padStart(2, "0")}`}`;
        issues.push({ field: "grossAmount", message: `Unit × harga menghasilkan ${expected}, berbeda dari nominalnya. Nominal ditulis sebelum biaya dan pajak.` });
      }
    }
    return { ...figures, calculated };
  }
  const known = { quantity: quantity ?? "0", unitPrice: unitPrice ?? "0", grossAmount: grossAmount ?? "0" };
  const result = calculateTradeFigure(first, known, calculatedFigureDigits(FUNDS.has(assetClass)));
  if (result === null) issues.push({ field: first, message: "Tidak bisa dihitung dari dua angka lainnya. Isi angka ini di file." });
  return { ...figures, [first]: result, calculated: first };
}

/**
 * Decides for every row whether it can be added to this ledger. `accepted`
 * holds the suspected duplicates that the user wants to add anyway. Nothing is
 * remembered between calls, so running it again with a newer ledger is safe.
 */
export function planImport({ rows, catalog, ledger, actions = [], now, accepted = new Set() }: {
  rows: readonly ImportRow[];
  catalog: readonly CatalogInstrument[];
  ledger: readonly LedgerEntry[];
  /** Splits and the like, which change how many units there are to sell. */
  actions?: readonly UnitAction[];
  now: Date;
  accepted?: ReadonlySet<number>;
}): PlannedRow[] {
  const known = new KnownInstruments(catalog);
  for (const { transaction } of rows) {
    if (transaction?.instrument && known.find(transaction.instrument) === undefined) known.add(transaction.instrument);
  }

  const settled = rows.map(({ rowNumber, transaction, issues: readIssues }) => {
    const issues = [...readIssues];
    if (transaction === null) return { rowNumber, issues, transaction: null };
    let { type } = transaction;
    let instrument: PlannedInstrument | null = null;
    if (NEEDS_INSTRUMENT.has(type) && transaction.instrument === null) issues.push({ field: "instrumentName", message: "Isi nama atau kode instrumennya." });
    // Cash is not an instrument, even when a file calls it one.
    if (transaction.instrument !== null && !CASH_TYPES.has(type)) {
      instrument = known.find(transaction.instrument) ?? null;
      if (instrument === null) issues.push({ field: "assetClass", message: "Instrumen ini belum ada di Iuno. Isi kelas asetnya, dan nama paling sedikit dua huruf, supaya bisa ditambahkan." });
    }
    const side = SIDES[type];
    if (side !== undefined && instrument !== null) {
      type = FUNDS.has(instrument.assetClass) ? (side === "buy" ? "subscription" : "redemption") : side;
    }
    if (Date.parse(transaction.occurredAt) > now.getTime()) issues.push({ field: "date", message: "Tanggal ini belum terjadi." });

    let figures: Pick<ImportTransaction, keyof TradeFigures | "calculated"> = { quantity: null, unitPrice: null, grossAmount: transaction.grossAmount, calculated: null };
    if (side !== undefined) figures = settleFigures(transaction, instrument?.assetClass ?? "", issues);
    else if (transaction.grossAmount === null) issues.push({ field: "grossAmount", message: "Nominal kosong." });
    // Units can be free, but only when the file says so.
    const isFree = side !== undefined && transaction.unitPrice !== null && isZero(transaction.unitPrice);
    if (figures.grossAmount !== null && isZero(figures.grossAmount) && !isFree) issues.push({ field: "grossAmount", message: "Nominal harus lebih dari nol." });
    if (instrument === null && !NEEDS_INSTRUMENT.has(type) && !(isZero(transaction.feeAmount) && isZero(transaction.taxAmount))) {
      issues.push({ field: isZero(transaction.feeAmount) ? "taxAmount" : "feeAmount", message: "Biaya atau pajak di jenis transaksi ini tidak akan mengurangi kas. Tulis sebagai baris Biaya atau Pajak tersendiri." });
    }
    return {
      rowNumber,
      issues,
      transaction: figures.grossAmount === null || (NEEDS_INSTRUMENT.has(type) && instrument === null) ? null
        : { ...transaction, ...figures, type, instrument, grossAmount: figures.grossAmount } satisfies PlannedTransaction,
    };
  });

  // Two entries are suspected to be one when these are equal. A time is often
  // left out or rounded, so against the ledger only the day counts.
  const signature = (when: string, { type, instrumentKey, quantity, grossAmount }: { type: ImportTransactionType; instrumentKey: string | null; quantity: string | null; grossAmount: string }) =>
    JSON.stringify([when, SIDES[type] ?? type, instrumentKey, SIDES[type] === undefined || quantity === null ? null : String(micros(quantity)), String(parseDecimal(grossAmount, MONEY_FRACTION_DIGITS))]);
  type Seen = { duplicateOf: DuplicateOf; reference: string | null };
  const inLedger = new Map<string, Seen[]>();
  const inFile = new Map<string, Seen[]>();
  const remember = (seen: Map<string, Seen[]>, key: string, entry: Seen) => {
    const entries = seen.get(key);
    if (entries === undefined) seen.set(key, [entry]);
    else entries.push(entry);
  };
  // Different references prove that two entries are not the same.
  const matching = (seen: Map<string, Seen[]>, key: string, reference: string | null) =>
    seen.get(key)?.find((entry) => entry.reference === null || reference === null || entry.reference === reference)?.duplicateOf;
  for (const entry of ledger) {
    remember(inLedger, signature(jakartaDayOf(entry.occurredAt), { ...entry, instrumentKey: entry.instrumentId }), { duplicateOf: { transactionId: entry.id }, reference: entry.externalReference });
  }

  const planned = settled.map(({ rowNumber, issues, transaction }): PlannedRow => {
    if (transaction === null || issues.length > 0) return { rowNumber, status: "error", transaction, issues, duplicateOf: null };
    const parts = { ...transaction, instrumentKey: transaction.instrument && known.keyOf(transaction.instrument) };
    const { externalReference: reference } = transaction;
    const moment = signature(transaction.occurredAt, parts);
    const duplicateOf = matching(inLedger, signature(jakartaDayOf(transaction.occurredAt), parts), reference) ?? matching(inFile, moment, reference);
    remember(inFile, moment, { duplicateOf: { rowNumber }, reference });
    return duplicateOf === undefined || accepted.has(rowNumber)
      ? { rowNumber, status: "valid", transaction, issues, duplicateOf: null }
      : { rowNumber, status: "duplicate", transaction, issues, duplicateOf };
  });

  const movementsOf = (id: string, instrumentKey: string | null, { type, quantity, occurredAt }: Pick<LedgerEntry, "type" | "quantity" | "occurredAt">): UnitMovement[] => {
    const side = SIDES[type];
    return side === undefined || instrumentKey === null || quantity === null ? [] : [{ id, instrumentId: instrumentKey, side, quantityMicros: micros(quantity), occurredAt }];
  };
  const uncovered = findUncoveredSales(
    ledger.flatMap((entry) => movementsOf(entry.id, entry.instrumentId, entry)),
    planned.flatMap(({ rowNumber, status, transaction }) => status === "valid" && transaction.instrument ? movementsOf(String(rowNumber), known.keyOf(transaction.instrument), transaction) : []),
    actions,
  );
  return planned.map((row) => {
    const reason = uncovered.get(String(row.rowNumber));
    if (reason === undefined || row.status !== "valid") return row;
    const message = reason === "not_held"
      ? "Unit yang dijual lebih banyak daripada yang dimiliki pada saat itu. Periksa juga baris pembeliannya."
      : "Unit ini masih dibutuhkan oleh penjualan yang sudah tercatat sesudahnya.";
    return { ...row, status: "error", issues: [{ field: "quantity", message }] };
  });
}

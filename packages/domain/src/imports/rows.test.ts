import { describe, expect, it } from "vitest";

import { detectDelimiter, formatCsv, parseCsv } from "./csv.js";
import { createImportTemplate, IMPORT_FIELD_LABELS, IMPORT_FIELDS, suggestColumns } from "./fields.js";
import { createProblemFile, readImportFile, readImportHeader, type ImportFormat } from "./rows.js";
import { MAX_IMPORT_ROWS } from "./table.js";

const format: ImportFormat = { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: IMPORT_FIELD_LABELS };
const HEADER = "Tanggal;Jenis;Nominal";
const simple: ImportFormat = { ...format, columns: { date: "Tanggal", type: "Jenis", grossAmount: "Nominal" } };

describe("parseCsv", () => {
  it("reads quotes, line breaks inside cells, and every line ending", () => {
    expect(parseCsv('\uFEFFa;"b ""x""; c"\r\n"baris 1\nbaris 2";d\re;\n', ";")).toEqual([
      { rowNumber: 1, cells: ["a", 'b "x"; c'] },
      { rowNumber: 2, cells: ["baris 1\nbaris 2", "d"] },
      { rowNumber: 3, cells: ["e", ""] },
    ]);
  });

  it("counts empty rows but leaves them out", () => {
    expect(parseCsv("a,b\n\n,,\nc,d", ",").map(({ rowNumber }) => rowNumber)).toEqual([1, 4]);
  });

  it("reads back what it writes", () => {
    const rows = [["a;b", 'kutip "x"', " spasi "], ["baris\nbaru", "", "1,5"]];
    expect(parseCsv(formatCsv(rows, ";"), ";").map(({ cells }) => cells)).toEqual([["a;b", 'kutip "x"', "spasi"], ["baris\nbaru", "", "1,5"]]);
  });
});

it("finds the delimiter in the header, also when names contain another one", () => {
  expect(detectDelimiter('Tanggal;"Unit, lembar";Nominal\n1,2;3')).toBe(";");
  expect(detectDelimiter("Tanggal,Jenis\n1;2;3;4")).toBe(",");
  expect(detectDelimiter("a\tb")).toBe("\t");
  expect(detectDelimiter("sep=,\r\na;b;c")).toBe(",");
  expect(detectDelimiter("satu kolom")).toBe(";");
});

describe("suggestColumns", () => {
  it("recognizes the template completely", () => {
    expect(suggestColumns(Object.values(IMPORT_FIELD_LABELS))).toEqual(IMPORT_FIELD_LABELS);
  });

  it("recognizes usual names once, and leaves the rest open", () => {
    expect(suggestColumns(["Trade Date", "SIDE", "Ticker", "Qty", "Price", "Total", "Fee", "Saldo"])).toEqual({
      date: "Trade Date", type: "SIDE", instrumentSymbol: "Ticker", quantity: "Qty", unitPrice: "Price", grossAmount: "Total", feeAmount: "Fee",
    });
    expect(suggestColumns(["Jumlah", "Nominal"])).toEqual({ grossAmount: "Nominal" });
  });
});

describe("readImportFile", () => {
  it("reads a row of the template", () => {
    const text = `${createImportTemplate()}23/12/2026 10:30;Beli;Bank Contoh;BCTH;Saham;Bank Contoh Tbk;100;5.250;525.000;1.500;0;Rutin;TRX-1\r\n`;
    expect(readImportFile(text, format)).toEqual({
      delimiter: ";",
      rows: [{
        rowNumber: 3,
        issues: [],
        transaction: {
          type: "buy", occurredAt: "2026-12-23T03:30:00.000Z", hasTime: true,
          instrument: { id: null, name: "Bank Contoh", symbol: "BCTH", assetClass: "equity", issuer: "Bank Contoh Tbk" },
          quantity: "100", unitPrice: "5250", grossAmount: "525000", calculated: null, feeAmount: "1500", taxAmount: "0",
          notes: "Rutin", externalReference: "TRX-1",
        },
      }],
    });
  });

  it("reports every unreadable cell of a row together", () => {
    const result = readImportFile(`${HEADER}\n31/02/2026;Hadiah;dua juta\n;;\n01/01/2026;;5`, simple);
    if (result.problems) throw new Error("The file should be readable");
    expect(result.rows.map(({ rowNumber, issues }) => [rowNumber, issues.map(({ field }) => field)])).toEqual([[2, ["date", "type", "grossAmount"]], [4, ["type"]]]);
  });

  it("notices when a decimal comma has split a cell", () => {
    const result = readImportFile("Tanggal,Jenis,Nominal\n01/01/2026,Setoran,1000,50", simple);
    expect(result).toMatchObject({ rows: [{ transaction: null, issues: [{ field: null, message: expect.stringContaining("4 kolom") }] }] });
  });

  it.each([
    ["an empty file", "", "kosong"],
    ["only a header", HEADER, "hanya berisi judul"],
    ["a spreadsheet", "PK\u0003\u0004\0\0", "bukan file CSV"],
    ["a quote that never ends", `${HEADER}\n01/01/2026;"Setoran;5\n`, "baris 2"],
    ["too many rows", `${HEADER}\n${"01/01/2026;Setoran;5\n".repeat(MAX_IMPORT_ROWS + 1)}`, "paling banyak 5000"],
  ])("refuses %s", (_name, text, message) => {
    expect(readImportFile(text, simple).problems).toEqual([{ field: null, message: expect.stringContaining(message) }]);
  });

  it("accepts the largest file", () => {
    const result = readImportFile(`${HEADER}\n${"01/01/2026;Setoran;5\n".repeat(MAX_IMPORT_ROWS)}`, simple);
    expect(result).toMatchObject({ rows: { length: MAX_IMPORT_ROWS } });
  });

  it("names the columns that are missing, doubled, or used twice", () => {
    const problemsOf = (header: string, columns: ImportFormat["columns"]) => readImportFile(`${header}\n1;2;3`, { ...format, columns }).problems?.map(({ field, message }) => [field, message]);
    expect(problemsOf("Tanggal;Jenis;Nilai", simple.columns)).toEqual([["grossAmount", 'Kolom "Nominal" tidak ada di file.']]);
    expect(problemsOf("Tanggal;Jenis;Nominal;Nominal", simple.columns)).toEqual([["grossAmount", expect.stringContaining("2 kolom")]]);
    expect(problemsOf("Tanggal;Jenis", { date: "Tanggal", type: "Tanggal", grossAmount: "Jenis" })).toEqual([["type", expect.stringContaining("dua isian")]]);
    expect(problemsOf("Tanggal;Unit", { quantity: "Unit" })?.map(([field]) => field)).toEqual(["date", "type", "grossAmount"]);
  });

  it("finds columns whatever the letter case", () => {
    expect(readImportFile("TANGGAL;jenis;Nominal\n01/01/2026;Setoran;5", simple).problems).toBeUndefined();
  });
});

it("shows the header and first rows of a file, without the hint for Excel", () => {
  const text = `sep=;\n${IMPORT_FIELDS.slice(0, 2).join(";")}\n${"1;2\n".repeat(9)}`;
  expect(readImportHeader(text)).toEqual({ delimiter: ";", headers: ["date", "type"], samples: Array(5).fill(["1", "2"]) });
  expect(readImportHeader("")).toBeNull();
  // Google Sheets keeps the hint as a row of its own.
  expect(readImportHeader("sep=;,,\na,b,c", ",")?.headers).toEqual(["a", "b", "c"]);
});

describe("createProblemFile", () => {
  it("keeps the chosen rows as they were and adds the reason", () => {
    const text = 'sep=;\nTanggal;Jenis;Catatan\n01/01/2026;Setoran;a\n\n31/02/2026;?;"b; ""c"""\n';
    expect(createProblemFile(text, ";", new Map([[5, "Tanggal salah."]]))).toBe('Tanggal;Jenis;Catatan;Alasan\r\n31/02/2026;?;"b; ""c""";Tanggal salah.\r\n');
  });

  it("keeps the reason in its own column when a row is too long", () => {
    expect(createProblemFile("A,B\n1,2,3", ",", new Map([[2, "Tiga kolom"]]))).toBe("A,B,,Alasan\r\n1,2,3,Tiga kolom\r\n");
  });
});

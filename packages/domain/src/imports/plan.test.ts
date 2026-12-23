import { describe, expect, it } from "vitest";

import { IMPORT_FIELD_LABELS } from "./fields.js";
import { planImport, type CatalogInstrument, type LedgerEntry } from "./plan.js";
import { readImportFile, type ImportRow } from "./rows.js";

const now = new Date("2026-12-23T03:00:00.000Z");
const fund: CatalogInstrument = { id: "fund", name: "Dana Pasar Uang Contoh", symbol: null, assetClass: "money_market_fund" };
const stock: CatalogInstrument = { id: "stock", name: "Bank Contoh Tbk", symbol: "BCTH", assetClass: "equity" };

const HEADER = "Tanggal;Jenis;Nama instrumen;Kode instrumen;Kelas aset;Penerbit/manajer;Unit;Harga per unit;Nominal;Biaya;Pajak;Catatan;Referensi";
function read(...lines: string[]): readonly ImportRow[] {
  const result = readImportFile([HEADER, ...lines].join("\n"), { numberFormat: "id", dateFormat: "YYYY-MM-DD", columns: IMPORT_FIELD_LABELS });
  if (result.problems) throw new Error(JSON.stringify(result.problems));
  return result.rows;
}
const plan = (lines: string[], options: Partial<Parameters<typeof planImport>[0]> = {}) =>
  planImport({ rows: read(...lines), catalog: [fund, stock], ledger: [], now, ...options });
const statuses = (...given: Parameters<typeof plan>) => plan(...given).map(({ status, issues }) => status === "error" ? issues.map(({ field }) => field).join() : status);
const entry = (change: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id: "entry", type: "cash_deposit", instrumentId: null, occurredAt: "2026-08-01T05:00:00.000Z", quantity: null, grossAmount: "500000.00", externalReference: null, ...change,
});

describe("planImport", () => {
  it("accepts a clean file with all kinds of transactions", () => {
    expect(statuses([
      "2026-08-01;Setoran;;;;;;;5.000.000;;;;",
      "2026-08-02;Beli;;BCTH;;;100;5.000;500.000;750;;;",
      "2026-08-03;Subscription;Dana Pasar Uang Contoh;;;;131,2804;1.523,4567;200.000;;;;",
      "2026-08-04;Dividen;;BCTH;;;;;10.000;;1.000;;",
      "2026-08-05;Jual;;BCTH;;;40;5.500;220.000;330;220;;",
      "2026-08-06;Redemption;Dana Pasar Uang Contoh;;;;31,2804;1.530;47.859;;;;",
      "2026-08-07;Biaya;;;;;;;6.500;;;;",
      "2026-08-08;Pajak;;;;;;;1.300;;;;",
      "2026-08-09;Penarikan;;;;;;;100.000;;;;",
    ])).toEqual(Array(9).fill("valid"));
  });

  it("calculates the figure that is missing and says which one", () => {
    const rows = plan([
      "2026-08-01;Beli;;BCTH;;;100;5.000;;;;;",
      "2026-08-01;Beli;Dana Pasar Uang Contoh;;;;;1.523,4567;200.000;;;;",
      "2026-08-01;Beli;;BCTH;;;3;;10.000;;;;",
    ]);
    expect(rows.map(({ transaction }) => transaction)).toMatchObject([
      { calculated: "grossAmount", grossAmount: "500000" },
      { calculated: "quantity", quantity: "131.2804", type: "subscription" },
      { calculated: "unitPrice", unitPrice: "3333.33333333", type: "buy" },
    ]);
    expect(statuses(["2026-08-01;Beli;;BCTH;;;100;;;;;;", "2026-08-01;Beli;;BCTH;;;100;5.000;400.000;;;;"])).toEqual(["unitPrice", "grossAmount"]);
    expect(plan(["2026-08-01;Beli;;BCTH;;;100;5.000;400.000;;;;"])[0]?.issues[0]?.message).toContain("Rp500.000,");
  });

  it("recognizes instruments by symbol or name, and adds new ones once", () => {
    const rows = plan([
      "2026-08-01;Beli;BANK CONTOH, TBK.;;;;1;5.000;5.000;;;;",
      "2026-08-02;Jual;;NEWX;;;1;100;100;;;;",
      "2026-08-01;Beli;Perusahaan Baru;NEWX;Saham;Grup Baru;5;100;500;;;;",
      "2026-08-02;Jual;Perusahaan Baru;;;;1;100;100;;;;",
      "2026-08-02;Beli;Tidak Dikenal;;;;1;100;100;;;;",
    ]);
    expect(rows.map(({ transaction }) => transaction?.instrument?.name)).toEqual(["Bank Contoh Tbk", "Perusahaan Baru", "Perusahaan Baru", "Perusahaan Baru", undefined]);
    expect(rows[0]?.transaction?.instrument).toMatchObject({ id: "stock", assetClass: "equity" });
    expect(rows[1]?.transaction?.instrument).toEqual({ id: null, name: "Perusahaan Baru", symbol: "NEWX", assetClass: "equity", issuer: "Grup Baru" });
    expect(rows[4]).toMatchObject({ status: "error", issues: [{ field: "assetClass" }] });
  });

  it("suspects entries of the ledger from the same day, but not from another", () => {
    const ledger = [
      entry(),
      entry({ id: "bought", type: "buy", instrumentId: "fund", quantity: "10.00000000", grossAmount: "15000.00" }),
    ];
    const rows = plan([
      "2026-08-01 21:00;Setoran;;;;;;;500.000;;;;",
      "2026-08-02;Setoran;;;;;;;500.000;;;;",
      "2026-08-01;Setoran;;;;;;;500.001;;;;",
      "2026-08-01;Penarikan;;;;;;;500.000;;;;",
      "2026-08-01;Subscription;Dana Pasar Uang Contoh;;;;10;1.500;15.000;;;;",
      "2026-08-01;Subscription;Dana Pasar Uang Contoh;;;;10,01;1.500;15.015;;;;",
    ], { ledger });
    expect(rows.map(({ duplicateOf }) => duplicateOf)).toEqual([{ transactionId: "entry" }, null, null, null, { transactionId: "bought" }, null]);
  });

  it("suspects repeated rows, unless their time or reference differs", () => {
    const deposit = (time: string, reference: string) => `2026-08-01${time};Setoran;;;;;;;500.000;;;;${reference}`;
    expect(plan([deposit("", ""), deposit("", "")]).map(({ duplicateOf }) => duplicateOf)).toEqual([null, { rowNumber: 2 }]);
    expect(statuses([deposit(" 08:00", ""), deposit(" 09:00", "")])).toEqual(["valid", "valid"]);
    expect(statuses([deposit("", "A"), deposit("", "B"), deposit("", "A")])).toEqual(["valid", "valid", "duplicate"]);
    expect(statuses([deposit("", "A")], { ledger: [entry({ externalReference: "B" })] })).toEqual(["valid"]);
    expect(statuses([deposit("", "A")], { ledger: [entry({ externalReference: "B" }), entry()] })).toEqual(["duplicate"]);
  });

  it("adds a suspected duplicate when the user says so", () => {
    expect(statuses(["2026-08-01;Setoran;;;;;;;500.000;;;;"], { ledger: [entry()], accepted: new Set([2]) })).toEqual(["valid"]);
  });

  it("checks units in the order of time, together with the ledger", () => {
    const ledger = [
      entry({ id: "bought", type: "buy", instrumentId: "stock", quantity: "10", occurredAt: "2026-08-01T03:00:00.000Z" }),
      entry({ id: "sold", type: "sell", instrumentId: "stock", quantity: "10", occurredAt: "2026-08-10T03:00:00.000Z" }),
    ];
    const sale = (day: string, units: string) => `2026-08-${day};Jual;;BCTH;;;${units};5.000;${Number(units) * 5}.000;;;;`;
    const rows = plan([sale("05", "4"), sale("20", "1")], { ledger });
    expect(rows.map(({ issues }) => issues[0]?.message)).toEqual([expect.stringContaining("masih dibutuhkan"), expect.stringContaining("lebih banyak daripada")]);
    expect(statuses([sale("05", "4"), "2026-08-04;Beli;;BCTH;;;4;5.000;20.000;;;;"], { ledger })).toEqual(["valid", "valid"]);
    // A purchase that is left out as a duplicate gives no extra units.
    expect(statuses([sale("02", "11"), "2026-08-01;Beli;;BCTH;;;10;50.000;500.000;;;;"], { ledger: [ledger[0] as LedgerEntry] })).toEqual(["quantity", "duplicate"]);
  });

  it("refuses the future, empty amounts, and costs that would be lost", () => {
    expect(statuses([
      "2026-12-24;Setoran;;;;;;;500.000;;;;",
      "2026-12-23;Setoran;;;;;;;;;;;",
      "2026-12-23;Setoran;;;;;;;0;;;;",
      "2026-12-23;Setoran;;;;;;;500.000;5.000;;;",
      "2026-12-23;Dividen;;;;;;;500.000;;;;",
    ])).toEqual(["date", "grossAmount", "grossAmount", "feeAmount", "instrumentName"]);
  });

  it("stays quick with the largest file", () => {
    const rows = read(...Array.from({ length: 5_000 }, (_, index) => `2026-08-01;${index % 2 === 0 ? "Beli" : "Jual"};Bank Contoh Tbk;;;;${index + 1 - (index % 2)};5;${(index + 1 - (index % 2)) * 5};;;;`));
    const started = process.cpuUsage();
    expect(planImport({ rows, catalog: [stock], ledger: [], now }).every(({ status }) => status === "valid")).toBe(true);
    // Not the time that passed: other tests may keep the computer busy.
    expect(process.cpuUsage(started).user / 1_000).toBeLessThan(2_000);
  });
});

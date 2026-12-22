import { describe, expect, it } from "vitest";

import { csvPriceProvider, manualPriceProvider, ProviderRequestError, rowNumberOf, type CsvPriceRequest } from "./index.js";
import { describePriceProvider } from "./testing/contract.js";

const file: CsvPriceRequest = {
  content: "sep=;\r\nTanggal;Kode;Nama;NAB\r\n18/12/2026;IPU;;1.523,4567\r\n\r\n21/12/2026 16:15;;Iuno Pasar Uang;1.524\r\n",
  source: "Laporan manajer investasi",
  instrumentId: null,
  format: { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: { date: "Tanggal", unitPrice: "NAB", instrumentSymbol: "Kode", instrumentName: "Nama" } },
};

describePriceProvider(manualPriceProvider, {
  request: { instrumentId: "00000000-0000-4000-8000-000000000001", date: "2026-12-21", unitPrice: "1523.45670", source: " Laman bursa " },
  prices: [{ instrument: { id: "00000000-0000-4000-8000-000000000001", symbol: null, name: null }, asOf: "2026-12-20T17:00:00.000Z", unitPrice: "1523.4567", source: "Laman bursa" }],
});

describePriceProvider(csvPriceProvider, {
  request: file,
  prices: [
    { instrument: { id: null, symbol: "IPU", name: null }, asOf: "2026-12-17T17:00:00.000Z", unitPrice: "1523.4567", source: "Laporan manajer investasi" },
    { instrument: { id: null, symbol: null, name: "Iuno Pasar Uang" }, asOf: "2026-12-20T17:00:00.000Z", unitPrice: "1524", source: "Laporan manajer investasi" },
  ],
});

describe("CSV prices", () => {
  const read = async (change: Partial<CsvPriceRequest>) => (await csvPriceProvider.fetch({ ...file, ...change })).map((raw) => ({ rowNumber: rowNumberOf(raw.payload), ...csvPriceProvider.normalize(raw) }));
  const problemsOf = (change: Partial<CsvPriceRequest>) => csvPriceProvider.fetch({ ...file, ...change }).then(() => [], (error: unknown) => {
    if (error instanceof ProviderRequestError) return error.problems.map(({ field }) => field);
    throw error;
  });

  it("remembers the place in the file", async () => {
    expect((await read({})).map(({ rowNumber }) => rowNumber)).toEqual([3, 5]);
  });

  it("takes the instrument from the request when the file is about one", async () => {
    const columns = { date: "Tanggal", unitPrice: "NAB" };
    expect(await read({ instrumentId: "id-1", format: { ...file.format, columns } })).toMatchObject([{ instrument: { id: "id-1", symbol: null, name: null }, issues: [] }, { issues: [] }]);
    expect(await problemsOf({ format: { ...file.format, columns } })).toEqual(["instrumentName"]);
  });

  it("explains every cell that it cannot use", async () => {
    const rows = await read({ content: "Tanggal;Kode;Nama;NAB\n31/02/2026;;;abc\n;IPU;;0\n18/12/2026;IPU;;1;5\n" });
    expect(rows.map(({ issues }) => issues.map(({ field }) => field))).toEqual([["instrument", "date", "unitPrice"], ["date", "unitPrice"], [null]]);
  });

  it("refuses a file or columns that cannot work", async () => {
    expect(await problemsOf({ content: "%PDF-1.7" })).toEqual([null]);
    expect(await problemsOf({ content: "Tanggal;Kode;Nama;NAB\n" })).toEqual([null]);
    expect(await problemsOf({ format: { ...file.format, columns: { instrumentSymbol: "Simbol" } } })).toEqual(["instrumentSymbol", "date", "unitPrice"]);
  });
});

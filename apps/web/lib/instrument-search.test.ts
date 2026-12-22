import { expect, it } from "vitest";
import { findSimilarInstruments, searchInstruments } from "./instrument-search";

const catalog = [
  { name: "Sucorinvest Money Market Fund", symbol: null },
  { name: "Sucorinvest Equity Fund", symbol: null },
  { name: "Bank Central Asia Tbk", symbol: "BBCA" },
  { name: "Reksa Dana Pasar Uang Contoh", symbol: "RDPU" },
];
const names = (items: { name: string }[]) => items.map(({ name }) => name);

it("finds every word in any order, also in the symbol", () => {
  expect(names(searchInstruments("market sucor", catalog))).toEqual(["Sucorinvest Money Market Fund"]);
  expect(names(searchInstruments("bbca", catalog))).toEqual(["Bank Central Asia Tbk"]);
  expect(searchInstruments("  ", catalog)).toHaveLength(4);
  expect(searchInstruments("saham", catalog)).toEqual([]);
});

it.each([
  ["sucorinvest  money-market fund", "", "Sucorinvest Money Market Fund"],
  ["BCA", "bbca", "Bank Central Asia Tbk"],
])("recognizes the same instrument: %s", (name, symbol, expected) => expect(findSimilarInstruments({ name, symbol }, catalog).same?.name).toBe(expected));

it("names what may be the same, but not what only shares a common word", () => {
  expect(names(findSimilarInstruments({ name: "Reksa Dana Sucorinvest Money Market", symbol: "" }, catalog).similar)).toEqual(["Sucorinvest Money Market Fund"]);
  expect(names(findSimilarInstruments({ name: "Pasar Uang Contoh Syariah", symbol: "" }, catalog).similar)).toEqual(["Reksa Dana Pasar Uang Contoh"]);
  expect(findSimilarInstruments({ name: "Reksa Dana Fund", symbol: "" }, catalog)).toEqual({ same: undefined, similar: [] });
  expect(findSimilarInstruments({ name: "", symbol: "" }, catalog)).toEqual({ same: undefined, similar: [] });
});

import type { PortfolioInstrument } from "@iuno/contracts";

type Named = Pick<PortfolioInstrument, "name" | "symbol">;

const words = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** In so many names that sharing them says nothing. */
const COMMON = new Set(["reksa", "dana", "reksadana", "fund", "pt", "tbk", "the"]);
const distinctive = (text: string) => new Set(words(text).filter((word) => !COMMON.has(word)));

const sameSymbol = (a: string | null | undefined, b: string | null | undefined) => Boolean(a?.trim() && b?.trim()) && a?.trim().toUpperCase() === b?.trim().toUpperCase();
const sameName = (a: string, b: string) => words(a).join(" ") === words(b).join(" ");

/** The instruments that have every word of the query, in any order. All of them without a query. */
export function searchInstruments<Item extends Named>(query: string, catalog: readonly Item[]): Item[] {
  const wanted = words(query);
  return catalog.filter(({ name, symbol }) => {
    const text = words(`${name} ${symbol ?? ""}`);
    return wanted.every((word) => text.some((part) => part.includes(word)));
  });
}

/**
 * What may be the same instrument under a slightly different name, so it is not
 * recorded twice. `same` is certain: an equal name or symbol.
 */
export function findSimilarInstruments<Item extends Named>({ name, symbol }: { name: string; symbol: string }, catalog: readonly Item[]): { same: Item | undefined; similar: Item[] } {
  const wanted = distinctive(name);
  const similar = catalog.filter((item) => {
    const own = distinctive(item.name);
    const shared = [...wanted].filter((word) => own.has(word)).length;
    return shared > 0 && shared / Math.min(wanted.size, own.size) >= 0.6;
  });
  const same = catalog.find((item) => sameSymbol(symbol, item.symbol) || (name.trim() !== "" && sameName(name, item.name)));
  return { same, similar: similar.filter((item) => item !== same) };
}

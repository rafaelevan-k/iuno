import type { PortfolioInstrument } from "@iuno/contracts";
import { InstrumentIndex, wordsOf as words } from "@iuno/domain/portfolio";

/** What is needed to recognise an instrument and to choose it. */
export type KnownInstrument = Pick<PortfolioInstrument, "id" | "assetClass" | "symbol" | "name">;
type Named = Pick<PortfolioInstrument, "name" | "symbol">;

/** In so many names that sharing them says nothing. */
const COMMON = new Set(["reksa", "dana", "reksadana", "fund", "pt", "tbk", "the"]);
const distinctive = (text: string) => new Set(words(text).filter((word) => !COMMON.has(word)));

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
  const same = new InstrumentIndex(catalog).find({ name, symbol });
  return { same, similar: similar.filter((item) => item !== same) };
}

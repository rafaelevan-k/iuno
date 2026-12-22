type Named = Readonly<{ name: string; symbol: string | null }>;

/** Lower-case words without accents or punctuation. */
export const wordsOf = (text: string): string[] =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const symbolKey = (symbol: string | null | undefined) => symbol?.trim().toUpperCase() ?? "";
const nameKey = (name: string | null | undefined) => wordsOf(name ?? "").join(" ");

/** Finds instruments that are certainly the same, going by an equal symbol or name. */
export class InstrumentIndex<Item extends Named> {
  private readonly bySymbol = new Map<string, Item>();
  private readonly byName = new Map<string, Item>();

  constructor(items: Iterable<Item> = []) {
    for (const item of items) this.add(item);
  }

  /** The first instrument with a symbol or name keeps it. */
  add(item: Item): void {
    for (const [index, key] of [[this.bySymbol, symbolKey(item.symbol)], [this.byName, nameKey(item.name)]] as const) {
      if (key !== "" && !index.has(key)) index.set(key, item);
    }
  }

  find({ name, symbol }: Readonly<{ name?: string | null | undefined; symbol?: string | null | undefined }>): Item | undefined {
    return this.bySymbol.get(symbolKey(symbol)) ?? this.byName.get(nameKey(name));
  }
}

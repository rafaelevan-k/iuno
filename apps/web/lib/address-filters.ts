import type { z } from "zod";

type Values = Record<string, string | undefined>;

/**
 * Filters of a list that live in the address, so a link or a reload keeps
 * them. `parameters` gives each filter its name there. The schema has to turn
 * anything unreadable into the default instead of failing.
 */
export function createAddressFilters<Filters extends Values>(schema: z.ZodType<Filters>, parameters: Record<keyof Filters & string, string>) {
  const names = Object.keys(parameters) as (keyof Filters & string)[];
  // With every name in it, so that writing it removes every filter.
  const none: Filters = { ...Object.fromEntries(names.map((name) => [name, undefined])), ...schema.parse({}) };
  return {
    none,
    read: (address: { get(name: string): string | null }): Filters =>
      schema.parse(Object.fromEntries(names.map((name) => [name, address.get(parameters[name]) ?? undefined]))),
    /** Changes only what is in `changes`; `undefined` removes a filter. */
    write(url: URL, changes: Partial<Filters>) {
      for (const name of names) {
        if (!(name in changes)) continue;
        const value = changes[name];
        if (value === undefined || value === none[name]) url.searchParams.delete(parameters[name]);
        else url.searchParams.set(parameters[name], value);
      }
    },
    count: (filters: Filters) => names.filter((name) => filters[name] !== none[name]).length,
  };
}

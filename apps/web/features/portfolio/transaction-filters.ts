import { PortfolioTransactionTypeSchema } from "@iuno/contracts";
import { z } from "zod";

const optional = <Schema extends z.ZodType>(schema: Schema) => schema.optional().catch(undefined);

/** What the address can say about the list. Anything unreadable is left out instead of failing. */
const AddressSchema = z.object({
  type: optional(PortfolioTransactionTypeSchema),
  instrumentId: optional(z.uuid()),
  goalId: optional(z.uuid()),
  from: optional(z.iso.date()),
  to: optional(z.iso.date()),
  status: z.enum(["active", "voided", "all"]).catch("active"),
  search: optional(z.string().trim().min(1).max(100)),
});

export type TransactionFilters = z.infer<typeof AddressSchema>;

/** The names in the address; "goal" is what the goals page links with. */
const PARAMETERS = { type: "type", instrumentId: "instrument", goalId: "goal", from: "from", to: "to", status: "status", search: "q" } as const satisfies Record<keyof TransactionFilters, string>;
const FILTERS = Object.keys(PARAMETERS) as (keyof TransactionFilters)[];

export function readFilters(address: { get(name: string): string | null }): TransactionFilters {
  const filters = AddressSchema.parse(Object.fromEntries(FILTERS.map((filter) => [filter, address.get(PARAMETERS[filter]) ?? undefined])));
  // The API refuses a period that ends before it starts.
  return filters.from && filters.to && filters.from > filters.to ? { ...filters, to: undefined } : filters;
}

/** Changes only what is in `changes`; `undefined` removes a filter. */
export function writeFilters(url: URL, changes: Partial<TransactionFilters>) {
  for (const filter of FILTERS) {
    if (!(filter in changes)) continue;
    const value = changes[filter];
    if (value === undefined || (filter === "status" && value === "active")) url.searchParams.delete(PARAMETERS[filter]);
    else url.searchParams.set(PARAMETERS[filter], value);
  }
}

export const NO_FILTERS: TransactionFilters = { type: undefined, instrumentId: undefined, goalId: undefined, from: undefined, to: undefined, status: "active", search: undefined };

export const countFilters = (filters: TransactionFilters) => FILTERS.filter((filter) => filters[filter] !== NO_FILTERS[filter]).length;

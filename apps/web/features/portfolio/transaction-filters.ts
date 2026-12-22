import { PortfolioTransactionTypeSchema } from "@iuno/contracts";
import { z } from "zod";
import { createAddressFilters } from "@/lib/address-filters";

const optional = <Schema extends z.ZodType>(schema: Schema) => schema.optional().catch(undefined);

const FiltersSchema = z.object({
  type: optional(PortfolioTransactionTypeSchema),
  instrumentId: optional(z.uuid()),
  goalId: optional(z.uuid()),
  from: optional(z.iso.date()),
  to: optional(z.iso.date()),
  status: z.enum(["active", "voided", "all"]).catch("active"),
  search: optional(z.string().trim().min(1).max(100)),
})
  // The API refuses a period that ends before it starts.
  .transform((filters) => filters.from && filters.to && filters.from > filters.to ? { ...filters, to: undefined } : filters);

export type TransactionFilters = z.infer<typeof FiltersSchema>;

/** "goal" is what the goals page links with. */
const address = createAddressFilters<TransactionFilters>(FiltersSchema, { type: "type", instrumentId: "instrument", goalId: "goal", from: "from", to: "to", status: "status", search: "q" });

export const { read: readFilters, write: writeFilters, count: countFilters, none: NO_FILTERS } = address;

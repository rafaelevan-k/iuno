import { RecommendationActionSchema } from "@iuno/contracts";
import { z } from "zod";
import { createAddressFilters } from "@/lib/address-filters";

const FilterSchema = z.object({ action: RecommendationActionSchema.optional().catch(undefined) });
export type HistoryFilter = z.infer<typeof FilterSchema>;

export const { read: readHistoryFilter, write: writeHistoryFilter } = createAddressFilters<HistoryFilter>(FilterSchema, { action: "action" });

import { EmotionSchema } from "@iuno/contracts";
import { z } from "zod";
import { createAddressFilters } from "@/lib/address-filters";

const FiltersSchema = z.object({
  search: z.string().trim().min(1).max(100).optional().catch(undefined),
  emotion: EmotionSchema.optional().catch(undefined),
  instrumentId: z.uuid().optional().catch(undefined),
  review: z.enum(["all", "due"]).catch("all"),
});
export type JournalFilters = z.infer<typeof FiltersSchema>;

export const { read: readFilters, write: writeFilters, count: countFilters, none: NO_FILTERS } =
  createAddressFilters<JournalFilters>(FiltersSchema, { search: "q", emotion: "emotion", instrumentId: "instrument", review: "review" });

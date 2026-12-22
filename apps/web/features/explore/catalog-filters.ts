import { AssetClassSchema, InstrumentListQuerySchema, InstrumentSortSchema, MetadataStatusSchema, MoneyAmountSchema, PriceQualitySchema } from "@iuno/contracts";
import { z } from "zod";
import { createAddressFilters } from "@/lib/address-filters";
import type { InstrumentQuery } from "@/lib/api/instruments";

const optional = <Schema extends z.ZodType>(schema: Schema) => schema.optional().catch(undefined);
const wholeNumber = (minimum: number, maximum: number) => z.string().regex(/^(0|[1-9]\d{0,3})$/).refine((text) => Number(text) >= minimum && Number(text) <= maximum);

const FiltersSchema = z.object({
  search: optional(z.string().trim().min(1).max(100)),
  assetClass: optional(AssetClassSchema.exclude(["cash"])),
  maxMinimumPurchase: optional(MoneyAmountSchema),
  maxRiskLevel: optional(wholeNumber(1, 7)),
  horizonMonths: optional(wholeNumber(0, 1_200)),
  metadata: optional(MetadataStatusSchema),
  priceQuality: optional(PriceQualitySchema),
  status: InstrumentListQuerySchema.shape.status.unwrap().catch("active"),
  sort: InstrumentSortSchema.catch("name"),
});

export type CatalogFilters = z.infer<typeof FiltersSchema>;

const address = createAddressFilters<CatalogFilters>(FiltersSchema, {
  search: "q", assetClass: "class", maxMinimumPurchase: "max", maxRiskLevel: "risk", horizonMonths: "months",
  metadata: "data", priceQuality: "price", status: "status", sort: "sort",
});

export const { read: readCatalogFilters, write: writeCatalogFilters, none: NO_CATALOG_FILTERS } = address;

/** Without the order: that hides nothing. */
export const countCatalogFilters = (filters: CatalogFilters) => address.count({ ...filters, sort: NO_CATALOG_FILTERS.sort });

/** These leave out every instrument for which the value is unknown. */
export const hasLimit = ({ maxMinimumPurchase, maxRiskLevel, horizonMonths }: CatalogFilters) => [maxMinimumPurchase, maxRiskLevel, horizonMonths].some((limit) => limit !== undefined);

export const toQuery = (filters: CatalogFilters): InstrumentQuery => filters;

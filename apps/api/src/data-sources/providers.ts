import type { AutomaticPriceProvider } from "@iuno/data-adapters";

/**
 * Sources that are asked every trading day, the preferred one first. None is
 * licensed yet, so prices come from people and files; see docs/data-sources.md
 * for how to add one.
 */
export const AUTOMATIC_PRICE_PROVIDERS: readonly AutomaticPriceProvider[] = [];

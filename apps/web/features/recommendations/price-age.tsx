import type { RecommendationListItem } from "@iuno/contracts";
import { DateTime } from "@/components/data/values";

/** How old the oldest price behind a recommendation is, for wherever only its summary is shown. */
export function PriceAge({ item: { pricesFrom, freshUntil } }: { item: RecommendationListItem }) {
  if (pricesFrom === null) return <span>Tidak memakai harga</span>;
  const isOutdated = freshUntil !== null && new Date(freshUntil) < new Date();
  return <span className={isOutdated ? "text-warning" : undefined}>Harga per <DateTime value={pricesFrom.oldest} />{isOutdated && ", sudah terlalu lama"}</span>;
}

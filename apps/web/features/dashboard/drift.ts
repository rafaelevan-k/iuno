import type { PortfolioSummary } from "@iuno/contracts";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatPercentPoints, signOf } from "@/lib/format";

type DriftItem = NonNullable<PortfolioSummary["allocationDrift"]>["items"][number];

/** As in "Kas 12,5 poin persentase di atas target". */
export const describeDrift = ({ assetClass, driftPercent }: DriftItem) =>
  `${ASSET_CLASS_LABELS[assetClass]} ${formatPercentPoints(driftPercent.replace(/^-/, ""))} di ${signOf(driftPercent) < 0 ? "bawah" : "atas"} target`;

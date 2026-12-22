import type { PriceQuality } from "@iuno/contracts";
import { StatusBadge } from "./status";

const STATUSES = { valid: "fresh", warning: "unusual", stale: "stale", unavailable: "no-price" } as const;

/** Whether a market price can be relied on. */
export const PriceQualityBadge = ({ quality }: { quality: PriceQuality }) => <StatusBadge status={STATUSES[quality]} />;

import type { DataSourceOverview } from "@iuno/contracts";
import { DateTime } from "@/components/data/values";
import { Badge } from "@/components/ui/badge";

type Provider = DataSourceOverview["providers"][number];

const STATES: Record<Provider["status"], { label: string; variant: "neutral" | "positive" | "warning" }> = {
  not_asked_yet: { label: "Belum pernah ditanya", variant: "neutral" },
  working: { label: "Berjalan", variant: "positive" },
  failing: { label: "Bermasalah", variant: "warning" },
  paused: { label: "Dijeda", variant: "warning" },
};
const FAILURES: Record<NonNullable<Provider["lastFailure"]>, string> = {
  TIMEOUT: "terlalu lama menjawab",
  UNAVAILABLE: "sedang tidak bisa dihubungi",
  RATE_LIMITED: "kuotanya habis",
  UNAUTHORIZED: "API key-nya ditolak",
  BAD_RESPONSE: "jawabannya tidak dikenali",
};

/** How a source of prices that is asked automatically does, in a list. `children` says more about it. */
export function ProviderRow({ provider: { name, status, lastSuccessAt, lastFailureAt, lastFailure, pausedUntil }, children }: { provider: Provider; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border py-4 first:border-t-0">
      <div className="grid min-w-0 flex-[1_1_240px] gap-1 text-sm">
        <h3 className="m-0 text-sm font-strong wrap-anywhere">{name}</h3>
        <p className="m-0 leading-relaxed text-muted-foreground">{lastSuccessAt === null ? "Belum pernah berhasil." : <>Terakhir berhasil <DateTime value={lastSuccessAt} />.</>}{status !== "working" && lastFailure !== null && <> Terakhir gagal <DateTime value={lastFailureAt} />: {FAILURES[lastFailure]}.</>}{status === "paused" && pausedUntil !== null && <> Ditanya lagi setelah <DateTime value={pausedUntil} />.</>}</p>
        {children}
      </div>
      <Badge variant={STATES[status].variant}>{STATES[status].label}</Badge>
    </li>
  );
}

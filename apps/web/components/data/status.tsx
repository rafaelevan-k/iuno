import { Icon, type IconName } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { DateTime } from "./values";

type Tone = React.ComponentProps<typeof Badge>["variant"];

/** Each status has its own words and icon, so color is never the only cue. */
const STATUSES = {
  fresh: { label: "Terkini", icon: "check", tone: "positive" },
  stale: { label: "Kedaluwarsa", icon: "clock", tone: "warning" },
  unusual: { label: "Perlu dicek", icon: "alert", tone: "warning" },
  "no-price": { label: "Belum ada harga pasar", icon: "info", tone: "neutral" },
  offline: { label: "Offline", icon: "offline", tone: "neutral" },
  "pending-sync": { label: "Menunggu sinkron", icon: "sync", tone: "default" },
  conflict: { label: "Konflik", icon: "alert", tone: "warning" },
  invalid: { label: "Tidak valid", icon: "close", tone: "negative" },
  "insufficient-data": { label: "Data belum cukup", icon: "info", tone: "neutral" },
} as const satisfies Record<string, { label: string; icon: IconName; tone: Tone }>;

export type DataStatus = keyof typeof STATUSES;

export function StatusBadge({ status, ...props }: Omit<React.ComponentProps<typeof Badge>, "children" | "variant"> & { status: DataStatus }) {
  const { label, icon, tone } = STATUSES[status];
  return <Badge variant={tone} {...props}><Icon name={icon} />{label}</Badge>;
}

export const CONFIDENCE_LABELS = { low: "Rendah", medium: "Sedang", high: "Tinggi" } as const;
const CONFIDENCE_STEPS = { low: 1, medium: 2, high: 3 } as const;

/**
 * How complete and recent the evidence is, not the chance of a return. The
 * reason is required because the level alone invites that misreading.
 */
export function Confidence({ level, reason, className }: { level: keyof typeof CONFIDENCE_LABELS; reason: React.ReactNode; className?: string }) {
  const filled = CONFIDENCE_STEPS[level];
  return (
    <div className={cn("grid gap-1.5", className)}>
      <span className="flex items-center gap-2 text-sm">
        <span aria-hidden="true" className="flex gap-1">
          {[1, 2, 3].map((step) => <span key={step} className={cn("h-1.5 w-4 rounded-pill", step <= filled ? "bg-iuno-blue-soft" : "bg-iuno-blue-soft/20")} />)}
        </span>
        <span>Keyakinan: <strong className="font-strong">{CONFIDENCE_LABELS[level]}</strong></span>
      </span>
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">{reason}</p>
    </div>
  );
}

/** Where a figure comes from and how old it is. */
export function SourceFreshness({ source, asOf, status, className }: { source: string; asOf: string | null; status: DataStatus; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground", className)}>
      <StatusBadge status={status} />
      <span>Sumber: {source}</span>
      <span>Data per <DateTime value={asOf} /></span>
    </div>
  );
}

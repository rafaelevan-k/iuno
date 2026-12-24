import { IconDisc } from "@/components/data/icon-disc";
import type { IconName } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type StateProps = {
  title: string;
  description: React.ReactNode;
  /** The level that follows the heading above. */
  as?: "h1" | "h2" | "h3";
  className?: string;
};

const frame = "grid justify-items-center gap-2 px-6 py-12 text-center";
const titleStyle = "m-0 text-section font-strong tracking-title";
const textStyle = "m-0 max-w-[46ch] text-sm leading-relaxed text-muted-foreground";

/** Nothing here yet, which is not a problem. Offer the step that fills it. */
export function EmptyState({ title, description, as: Heading = "h3", icon = "moon", action, className }: StateProps & { icon?: IconName; action?: React.ReactNode }) {
  return (
    <div className={cn(frame, className)}>
      <IconDisc icon={icon} tone="default" className="mb-3 size-14 [&_svg]:size-6" />
      <Heading className={titleStyle}>{title}</Heading>
      <p className={textStyle}>{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Something failed. Announced to screen readers when it appears. */
export function ErrorState({ title, description, as: Heading = "h2", onRetry, retrying = false, className }: StateProps & { onRetry: () => void; retrying?: boolean }) {
  return (
    <section role="alert" className={cn(frame, "rounded-xl bg-negative/10", className)}>
      <IconDisc icon="alert" tone="negative" className="mb-3 size-14 [&_svg]:size-6" />
      <Heading className={titleStyle}>{title}</Heading>
      <p className={textStyle}>{description}</p>
      <Button variant="secondary" className="mt-3" onClick={onRetry} disabled={retrying}>{retrying ? "Memuat…" : "Coba lagi"}</Button>
    </section>
  );
}

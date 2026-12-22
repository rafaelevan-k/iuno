import { Icon, type IconName } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type StateProps = {
  title: string;
  description: React.ReactNode;
  /** The level that follows the heading above. */
  as?: "h1" | "h2" | "h3";
  className?: string;
};

const frame = "grid justify-items-center gap-2 px-6 py-10 text-center";
const titleStyle = "m-0 font-display text-xl font-normal";
const textStyle = "m-0 max-w-[430px] text-body leading-relaxed text-muted-foreground";

/** Nothing here yet, which is not a problem. Offer the step that fills it. */
export function EmptyState({ title, description, as: Heading = "h3", icon = "moon", action, className }: StateProps & { icon?: IconName; action?: React.ReactNode }) {
  return (
    <div className={cn(frame, className)}>
      <Icon name={icon} className="mb-1 size-7 text-iuno-blue-soft" />
      <Heading className={titleStyle}>{title}</Heading>
      <p className={textStyle}>{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Something failed. Announced to screen readers when it appears. */
export function ErrorState({ title, description, as: Heading = "h2", onRetry, retrying = false, className }: StateProps & { onRetry: () => void; retrying?: boolean }) {
  return (
    <section role="alert" className={cn(frame, "rounded-xl border border-negative/30 bg-negative/5", className)}>
      <Icon name="alert" className="mb-1 size-7 text-negative" />
      <Heading className={titleStyle}>{title}</Heading>
      <p className={textStyle}>{description}</p>
      <Button variant="secondary" className="mt-3" onClick={onRetry} disabled={retrying}>{retrying ? "Memuat…" : "Coba lagi"}</Button>
    </section>
  );
}

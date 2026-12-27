import { cn } from "@/lib/utils";

/** For what can be wider than the screen, such as a table. It takes the focus, so the arrow keys can scroll it. Named by `label`, or by an element through `aria-labelledby`. */
export function ScrollArea({ label, className, ...props }: React.ComponentProps<"div"> & { label?: string }) {
  return <div role="region" aria-label={label} tabIndex={0} className={cn("overflow-x-auto focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring", className)} {...props} />;
}

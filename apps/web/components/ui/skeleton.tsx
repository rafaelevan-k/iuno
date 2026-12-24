import { cn } from "@/lib/utils";

/** Decorative, unless it has a role: `role="status"` with a name says what is loading. */
function Skeleton({ className, role, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" role={role} aria-hidden={role === undefined || undefined} className={cn("animate-pulse rounded-sm bg-iuno-blue-soft/10", className)} {...props} />;
}

export { Skeleton };

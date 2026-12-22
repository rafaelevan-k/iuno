import { cn } from "@/lib/utils";

/** Decorative. Mark the region that is loading with aria-busy. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden="true" className={cn("animate-pulse rounded-sm bg-iuno-blue-soft/10", className)} {...props} />;
}

export { Skeleton };

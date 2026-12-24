import { cn } from "@/lib/utils";

/** Decorative, unless it has a role: `role="status"` with a name says what is loading. */
function Skeleton({ className, role, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" role={role} aria-hidden={role === undefined || undefined} className={cn("animate-shine rounded-md bg-crater/45 bg-[linear-gradient(100deg,transparent_35%,rgba(214,222,255,0.09)_50%,transparent_65%)] bg-size-[220%_100%]", className)} {...props} />;
}

export { Skeleton };

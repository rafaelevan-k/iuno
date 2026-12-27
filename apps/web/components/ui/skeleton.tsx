import { cn } from "@/lib/utils";

/** Decorative, unless it has a role: `role="status"` with a name says what is loading. */
function Skeleton({ className, role, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" role={role} aria-hidden={role === undefined || undefined} className={cn("animate-breathe rounded-md bg-crater/55", className)} {...props} />;
}

/**
 * Stands for text that is still loading, inside the element that will hold it. It takes the same room as `like`, also
 * where that wraps, so nothing below it moves later. The sample is never part of the page's text.
 */
function SkeletonText({ like, className }: { like: string; className?: string }) {
  return <span data-slot="skeleton" aria-hidden="true" data-like={like} className={cn("animate-breathe rounded-sm box-decoration-clone bg-crater/55 before:invisible before:content-[attr(data-like)]", className)} />;
}

export { Skeleton, SkeletonText };

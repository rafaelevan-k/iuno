import { cn } from "@/lib/utils";

/** One figure with its name, inside a `<dl>`. */
export function Figure({ term, note, className, children }: { term: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-xs text-muted-foreground">{term}</dt>
      <dd className={cn("m-0 text-lg font-strong wrap-anywhere", className)}>{children}</dd>
      {note && <dd className="m-0 text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

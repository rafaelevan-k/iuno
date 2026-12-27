import type { TermId } from "@iuno/domain/glossary";
import { Term } from "@/components/term";
import { cn } from "@/lib/utils";

/** One figure with its name, inside a `<dl>`. The name opens an explanation when it says which term it `explains`. */
export function Figure({ term, explains, note, className, children }: { term: string; explains?: TermId | undefined; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-xs text-muted-foreground">{explains ? <Term id={explains}>{term}</Term> : term}</dt>
      <dd className={cn("m-0 text-lg font-strong wrap-anywhere", className)}>{children}</dd>
      {note && <dd className="m-0 text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

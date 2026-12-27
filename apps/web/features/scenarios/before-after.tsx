import { cn } from "@/lib/utils";

export type Comparison = { label: string; note?: string | null; before: React.ReactNode; after: React.ReactNode };

export const COLUMNS = { before: "Sekarang", after: "Setelah simulasi" } as const;

const cell = "min-w-0 align-top sm:table-cell sm:border-t sm:border-border sm:py-3 sm:pl-4 sm:text-right";

/**
 * The present situation next to the simulated one. On a phone the name of a row
 * stands above both values. Changing `display` makes browsers forget what the
 * elements are, so each one names its role.
 */
export function BeforeAfter({ label, rows }: { label: string; rows: readonly Comparison[] }) {
  return (
    <table role="table" aria-label={label} className="group relative block w-full border-separate border-spacing-0 text-sm sm:table">
      <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
        <tr role="row">{["Yang dihitung", COLUMNS.before, COLUMNS.after].map((column) => <th key={column} role="columnheader" scope="col" className="pb-2 pl-4 text-right text-xs font-normal text-muted-foreground first:pl-0 first:text-left">{column}</th>)}</tr>
      </thead>
      <tbody role="rowgroup" className="block sm:table-row-group">
        {rows.map(({ label: name, note, before, after }) => (
          <tr key={name} role="row" className="grid gap-x-4 gap-y-2 border-t border-border py-3 2xs:grid-cols-2 group-first:first:border-t-0 group-first:first:pt-0 sm:table-row">
            <th role="rowheader" scope="row" className={cn(cell, "col-span-full text-left font-normal sm:pl-0 sm:text-left")}>{name}{note && <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{note}</span>}</th>
            <td role="cell" className={cn(cell, "text-muted-foreground")}><span aria-hidden="true" className="mb-0.5 block text-xs sm:hidden">{COLUMNS.before}</span>{before}</td>
            <td role="cell" className={cn(cell, "font-strong")}><span aria-hidden="true" className="mb-0.5 block text-xs font-normal text-muted-foreground sm:hidden">{COLUMNS.after}</span>{after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

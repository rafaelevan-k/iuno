import { cn } from "@/lib/utils";

/**
 * A table on wide screens and a card per row on narrow ones. Changing `display`
 * makes browsers forget what the elements are, so each one names its role.
 */
export function StackedTable({ label, columns, children }: { label: string; columns: readonly string[]; children: React.ReactNode }) {
  return (
    <div className="xl:-mx-4 xl:overflow-x-auto">
      <table role="table" aria-label={label} className="relative block w-full border-separate border-spacing-0 text-sm xl:table">
        <thead role="rowgroup" className="sr-only xl:not-sr-only xl:table-header-group">
          <tr role="row">
            {columns.map((column) => <th key={column} role="columnheader" scope="col" className="px-4 py-2.5 text-right text-xs font-normal whitespace-nowrap text-muted-foreground first:text-left">{column}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup" className="grid gap-3 md:grid-cols-2 xl:table-row-group">{children}</tbody>
      </table>
    </div>
  );
}

/** `interactive` when a click anywhere on it does something. */
export function StackedRow({ interactive = false, className, ...props }: React.ComponentProps<"tr"> & { interactive?: boolean }) {
  return <tr role="row" className={cn("relative grid content-start gap-x-4 gap-y-4 rounded-xl bg-card p-4 shadow-lit 2xs:grid-cols-2 xl:table-row xl:bg-transparent xl:p-0 xl:shadow-none xl:bg-[linear-gradient(var(--color-border),var(--color-border))] xl:bg-size-[calc(100%-2rem)_1px] xl:bg-top xl:bg-no-repeat", interactive && "transition-colors hover:bg-crater xl:hover:bg-transparent xl:*:transition-colors xl:hover:*:bg-crater/70", className)} {...props} />;
}

const cell = "min-w-0 xl:table-cell xl:px-4 xl:py-4 xl:align-top xl:first:rounded-l-lg xl:last:rounded-r-lg";

export function StackedRowHeader({ className, ...props }: React.ComponentProps<"th">) {
  return <th role="rowheader" scope="row" className={cn(cell, "col-span-full text-left font-normal", className)} {...props} />;
}

/** Repeats the column's name on a card, where the header is out of sight. */
export function StackedCell({ label, className, children, ...props }: React.ComponentProps<"td"> & { label: string }) {
  return (
    <td role="cell" className={cn(cell, "wrap-anywhere xl:text-right xl:wrap-normal", className)} {...props}>
      <span aria-hidden="true" className="mb-1 block text-xs text-muted-foreground xl:hidden">{label}</span>
      {children}
    </td>
  );
}

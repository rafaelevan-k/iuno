import { cn } from "@/lib/utils";

/**
 * A table on wide screens and a card per row on narrow ones. Changing `display`
 * makes browsers forget what the elements are, so each one names its role.
 */
export function StackedTable({ label, columns, children }: { label: string; columns: readonly string[]; children: React.ReactNode }) {
  return (
    <div className="xl:overflow-x-auto xl:rounded-xl xl:border xl:border-border xl:bg-panel">
      <table role="table" aria-label={label} className="relative block w-full border-separate border-spacing-0 text-sm xl:table">
        <thead role="rowgroup" className="sr-only xl:not-sr-only xl:table-header-group">
          <tr role="row">
            {columns.map((column) => <th key={column} role="columnheader" scope="col" className="px-4 py-3 text-right text-xs font-normal text-muted-foreground first:pl-5 first:text-left last:pr-5">{column}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup" className="grid gap-3 md:grid-cols-2 xl:table-row-group">{children}</tbody>
      </table>
    </div>
  );
}

export function StackedRow({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr role="row" className={cn("relative grid grid-cols-2 content-start gap-x-4 gap-y-4 rounded-xl border border-border bg-panel p-4 xl:table-row xl:border-0 xl:bg-none xl:p-0", className)} {...props} />;
}

const cell = "min-w-0 xl:table-cell xl:border-t xl:border-border xl:px-4 xl:py-4 xl:align-top";

export function StackedRowHeader({ className, ...props }: React.ComponentProps<"th">) {
  return <th role="rowheader" scope="row" className={cn(cell, "col-span-2 text-left font-normal xl:pl-5", className)} {...props} />;
}

/** Repeats the column's name on a card, where the header is out of sight. */
export function StackedCell({ label, className, children, ...props }: React.ComponentProps<"td"> & { label: string }) {
  return (
    <td role="cell" className={cn(cell, "wrap-anywhere xl:text-right xl:wrap-normal xl:last:pr-5", className)} {...props}>
      <span aria-hidden="true" className="mb-1 block text-xs text-muted-foreground xl:hidden">{label}</span>
      {children}
    </td>
  );
}

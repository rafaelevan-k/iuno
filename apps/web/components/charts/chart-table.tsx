import { useState } from "react";
import { ScrollArea } from "@/components/data/scroll-area";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ROWS = 30;

type Column = { name: string; align?: "right" };
type ChartTableProps = {
  label: string;
  /** The first one names the row. */
  columns: readonly Column[];
  rows: readonly { key: string; cells: readonly React.ReactNode[] }[];
  /** What a row is, for the button that shows all of them. */
  noun: string;
};

/** The figures of a chart, for who would rather read than look. */
export function ChartTable({ label, columns, rows, noun }: ChartTableProps) {
  const [all, setAll] = useState(false);
  const style = (index: number) => cn("px-3 py-3 font-normal first:pl-0 last:pr-0 xs:px-4", columns[index]?.align === "right" ? "text-right" : "text-left");
  return (
    <>
      <ScrollArea label={label}>
        <table className="w-full border-collapse text-sm" aria-label={label}>
          <thead><tr className="text-xs text-muted-foreground">{columns.map(({ name }, index) => <th key={name} scope="col" className={style(index)}>{name}</th>)}</tr></thead>
          <tbody>
            {(all ? rows : rows.slice(0, ROWS)).map(({ key, cells: [head, ...cells] }) => (
              <tr key={key} className="border-t border-border">
                <th scope="row" className={cn(style(0), "whitespace-nowrap")}>{head}</th>
                {cells.map((cell, index) => <td key={columns[index + 1]?.name} className={style(index + 1)}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollArea>
      {!all && rows.length > ROWS && <Button variant="secondary" className="justify-self-center" onClick={() => setAll(true)}>Tampilkan semua {rows.length} {noun}</Button>}
    </>
  );
}

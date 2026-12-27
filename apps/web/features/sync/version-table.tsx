import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { FieldValue, type VersionField } from "./conflict-fields";

export type Versions<Fields> = { device: Fields | null; server: Fields | null; base: Fields | null };

const cell = "min-w-0 text-left align-top text-sm leading-relaxed font-normal wrap-anywhere md:px-4 md:py-3.5";

/**
 * The versions next to each other, one field per row, without a side on which
 * it is deleted. On narrow screens the two that the user chooses from stay side
 * by side, with the old one below.
 */
export function VersionTable<Fields>({ label, fields, versions: { device, server, base } }: { label: string; fields: readonly VersionField<Fields>[]; versions: Versions<Fields> }) {
  const isCompared = device !== null && server !== null;
  const isSame = (field: VersionField<Fields>) => isCompared && field.text(device) === field.text(server);
  const filled = fields.filter((field) => [device, server, base].some((version) => version !== null && field.text(version) !== ""));
  const [different, same] = [filled.filter((field) => !isSame(field)), filled.filter(isSame)];
  const sides = [{ name: "Versi perangkat", version: device }, { name: "Versi server", version: server }].filter((side): side is { name: string; version: Fields & {} } => side.version !== null);

  const row = (field: VersionField<Fields>) => {
    const differs = isCompared && !isSame(field);
    return (
      <tr key={field.label} role="row" className={cn("grid gap-x-4 gap-y-2 border-t border-border py-4 2xs:grid-cols-2 md:table-row md:py-0 md:*:border-t md:*:border-border", differs && "md:bg-warning/6")}>
        <th role="rowheader" scope="row" className={cn(cell, "col-span-full font-strong")}>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">{field.label}{differs && <Badge variant="warning">Berbeda</Badge>}</span>
        </th>
        {sides.map(({ name, version }) => (
          <td key={name} role="cell" className={cn(cell, !isCompared && "max-md:col-span-full")}>
            <span aria-hidden="true" className="mb-0.5 block text-xs text-muted-foreground md:hidden">{name}</span>
            <FieldValue field={field} fields={version} />
            {base !== null && field.text(version) !== field.text(base) && <span className="mt-0.5 block text-xs text-warning">Diubah di sini</span>}
          </td>
        ))}
        {base !== null && (
          <td role="cell" className={cn(cell, "text-muted-foreground max-md:col-span-full")}>
            <span aria-hidden="true" className="text-xs md:hidden">Semula: </span><FieldValue field={field} fields={base} />
          </td>
        )}
      </tr>
    );
  };
  const table = (name: string, rows: readonly VersionField<Fields>[]) => (
    <table role="table" aria-label={name} className="block w-full border-separate border-spacing-0 md:table md:table-fixed">
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row">{["Isian", ...sides.map((side) => side.name), ...(base === null ? [] : ["Semula"])].map((column) => <th key={column} role="columnheader" scope="col" className="px-4 py-2.5 text-left text-xs font-normal text-muted-foreground first:w-44">{column}</th>)}</tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">{rows.map(row)}</tbody>
    </table>
  );
  return (
    <div className="grid gap-4 md:-mx-4">
      {different.length > 0 && table(label, different)}
      {same.length > 0 && (
        <details>
          <summary className="flex min-h-touch cursor-pointer items-center text-sm text-iuno-blue-soft underline-offset-4 hover:underline md:px-4">{same.length} isian sama di kedua versi</summary>
          {table("Isian yang sama", same)}
        </details>
      )}
    </div>
  );
}

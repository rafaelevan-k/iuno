import type { SyncConflictPreview } from "@iuno/contracts";
import { ScrollArea } from "@/components/data/scroll-area";
import { Money, Quantity } from "@/components/data/values";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { useConflictPreview } from "@/lib/queries/sync";
import type { TransactionConflict } from "./conflict-parts";

/** What the portfolio would become with the version of the device. With the one of the server nothing changes. */
export function ConflictImpact({ conflict: { id, server }, settling }: { conflict: TransactionConflict; settling: boolean }) {
  const { data, error, isFetching, refetch } = useConflictPreview(id, { choice: "device", serverVersion: server?.version ?? null }, !settling);
  if (data !== undefined) return <Impact preview={data} />;
  if (error === null) return <Skeleton className="h-24 w-full" />;
  return (
    <div role="alert" className="grid justify-items-start gap-3 rounded-md bg-warning/10 p-4 text-sm leading-relaxed">
      <p className="m-0">Dampak versi perangkat tidak bisa dihitung. {describeApiError(error)}</p>
      <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Menghitung…" : "Coba lagi"}</Button>
    </div>
  );
}

function Impact({ preview: { cashBefore, cashAfter, holdings } }: { preview: SyncConflictPreview }) {
  const rows = [
    ...(cashBefore === cashAfter ? [] : [{ label: "Kas", before: <Money value={cashBefore} />, after: <Money value={cashAfter} /> }]),
    ...holdings.flatMap(({ instrument, quantityBefore, quantityAfter, costBasisBefore, costBasisAfter }) => [
      ...(quantityBefore === quantityAfter ? [] : [{ label: instrument.name, before: <Quantity value={quantityBefore} />, after: <Quantity value={quantityAfter} /> }]),
      ...(costBasisBefore === costBasisAfter ? [] : [{ label: `Modal ${instrument.name}`, before: <Money value={costBasisBefore} />, after: <Money value={costBasisAfter} /> }]),
    ]),
  ];
  if (rows.length === 0) return <p className="m-0 max-w-[68ch] text-sm leading-relaxed">Kas dan unitmu tetap sama, versi mana pun yang kamu pilih.</p>;
  return (
    <ScrollArea label="Dampak versi perangkat"><table aria-label="Dampak versi perangkat" className="w-full border-separate border-spacing-0 text-sm">
      <thead><tr>{["Yang berubah", "Sekarang", "Dengan versi perangkat"].map((column) => <th key={column} scope="col" className="px-2 py-2 text-right text-xs font-normal text-muted-foreground first:pl-0 first:text-left last:pr-0">{column}</th>)}</tr></thead>
      <tbody>
        {rows.map(({ label, before, after }) => (
          <tr key={label} className="*:border-t *:border-border *:px-2 *:py-3 *:align-top *:first:pl-0 *:last:pr-0">
            <th scope="row" className="min-w-0 text-left font-normal wrap-anywhere">{label}</th>
            <td className="text-right text-muted-foreground">{before}</td>
            <td className="text-right font-strong">{after}</td>
          </tr>
        ))}
      </tbody>
    </table></ScrollArea>
  );
}

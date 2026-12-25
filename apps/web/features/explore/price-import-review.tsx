import type { PreviewPriceImport, PriceImportPreview, PriceImportResult, PriceImportRow } from "@iuno/contracts";
import { useId, useState } from "react";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StepActions } from "@/components/ui/step-actions";
import { describeApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import { useCommitPriceImport } from "@/lib/queries/prices";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { cn } from "@/lib/utils";

type Status = PriceImportRow["status"];

const STATUS: Record<Status, { label: string; variant: "positive" | "warning" | "neutral" | "negative" }> = {
  valid: { label: "Siap", variant: "positive" },
  warning: { label: "Perlu dicek", variant: "warning" },
  unchanged: { label: "Sudah ada", variant: "neutral" },
  error: { label: "Bermasalah", variant: "negative" },
};
const COLUMNS = ["Baris", "Tanggal", "Harga", "Status"];
const ROWS_PER_PAGE = 50;

function describeCounts({ counts }: PriceImportPreview) {
  if (counts.valid + counts.warning === 0) return counts.unchanged > 0 ? "Semua harga yang terbaca sudah tercatat. Tidak ada yang perlu disimpan." : "Tidak ada baris yang bisa disimpan. Baca alasannya, lalu perbaiki filenya atau ubah formatnya di langkah sebelumnya.";
  return [
    `${counts.valid} dari ${counts.total} baris siap disimpan.`,
    counts.warning > 0 && `${counts.warning} terlihat tidak wajar dan tidak ikut disimpan, kecuali kamu mencentangnya.`,
    counts.unchanged > 0 && `${counts.unchanged} sudah tercatat.`,
    counts.error > 0 && `${counts.error} bermasalah dan dilewati.`,
  ].filter(Boolean).join(" ");
}

function ReviewRow({ row, checked, disabled, onToggle }: { row: PriceImportRow; checked: boolean; disabled: boolean; onToggle: () => void }) {
  const id = useId();
  const { rowNumber, status, instrument, date, unitPrice, replaces, issues } = row;
  const selectable = status === "valid" || status === "warning";
  return (
    <StackedRow>
      <StackedRowHeader>
        <div className="flex items-start gap-3">
          {selectable ? <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={onToggle} /> : <Icon name={status === "error" ? "alert" : "check"} className={cn("mt-0.5 size-5 shrink-0", status === "error" ? "text-negative" : "text-muted-foreground")} />}
          <div className="grid min-w-0 gap-1">
            <label htmlFor={selectable ? id : undefined} className="text-base font-strong wrap-anywhere xl:text-sm"><span className="font-normal text-muted-foreground">{rowNumber}.</span> {instrument?.name ?? "Instrumen tidak dikenal"}</label>
            {issues.length > 0 && <ul className={cn("m-0 grid list-none gap-1 p-0 text-sm", status === "error" ? "text-negative" : status === "warning" ? "text-warning" : "text-muted-foreground")}>{issues.map(({ field, message }) => <li key={`${field}:${message}`} className="wrap-anywhere">{message}</li>)}</ul>}
          </div>
        </div>
      </StackedRowHeader>
      <StackedCell label="Tanggal" className={date === null ? "hidden" : undefined}>{date !== null && <time dateTime={date}>{formatDate(date)}</time>}</StackedCell>
      <StackedCell label="Harga" className={unitPrice === null ? "hidden" : undefined}>
        {unitPrice !== null && <Money value={unitPrice} fractionDigits={8} className="font-strong" />}
        {replaces !== null && <span className="mt-1 block text-xs text-muted-foreground">Mengganti <Money value={replaces} fractionDigits={8} /></span>}
      </StackedCell>
      <StackedCell label="Status"><Badge variant={STATUS[status].variant} className="xl:ml-auto">{STATUS[status].label}</Badge></StackedCell>
    </StackedRow>
  );
}

type ReviewProps = { file: PreviewPriceImport; preview: PriceImportPreview; onBack: () => void; onImported: (result: PriceImportResult) => void };

export function PriceImportReview({ file, preview, onBack, onImported }: ReviewProps) {
  const [filter, setFilter] = useState<Status | null>(null);
  const [shown, setShown] = useState(ROWS_PER_PAGE);
  /** Rows whose choice differs from the start: usable ones left out, unusual ones added. */
  const [changed, setChanged] = useState<ReadonlySet<number>>(new Set());
  const commit = useCommitPriceImport();
  const keyFor = useIdempotencyKey();
  const rows = filter === null ? preview.rows : preview.rows.filter(({ status }) => status === filter);
  const chosen = (status: Status) => preview.rows.flatMap((row) => row.status === status && changed.has(row.rowNumber) ? [row.rowNumber] : []);
  const [skipRows, acceptRows] = [chosen("valid"), chosen("warning")];
  const selected = preview.counts.valid - skipRows.length + acceptRows.length;

  function toggle(rowNumber: number) {
    setChanged((current) => {
      const next = new Set(current);
      if (!next.delete(rowNumber)) next.add(rowNumber);
      return next;
    });
  }
  function save() {
    const input = { ...file, skipRows, acceptRows };
    commit.mutate({ input, idempotencyKey: keyFor(input) }, { onSuccess: onImported });
  }

  const filters: [Status | null, string, number][] = [[null, "Semua", preview.counts.total], ...Object.entries(STATUS).map(([status, { label }]): [Status, string, number] => [status as Status, label, preview.counts[status as Status]])];
  return (
    <div className="grid min-w-0 gap-5">
      <p className="m-0 text-sm leading-relaxed text-muted-foreground">{describeCounts(preview)}</p>
      <div role="group" aria-label="Tampilkan baris" className="flex flex-wrap gap-2">
        {filters.map(([status, label, count]) => <Button key={label} variant={filter === status ? "secondary" : "outline"} aria-pressed={filter === status} disabled={count === 0 && filter !== status} className={cn(filter === status && "border-iuno-blue/45")} onClick={() => { setFilter(status); setShown(ROWS_PER_PAGE); }}>{label} ({count})</Button>)}
      </div>
      <StackedTable label="Isi file" columns={COLUMNS}>
        {rows.slice(0, shown).map((row) => <ReviewRow key={row.rowNumber} row={row} checked={(row.status === "valid") !== changed.has(row.rowNumber)} disabled={commit.isPending} onToggle={() => toggle(row.rowNumber)} />)}
      </StackedTable>
      {rows.length > shown && <Button variant="secondary" className="justify-self-center" onClick={() => setShown(shown + ROWS_PER_PAGE)}>Tampilkan baris berikutnya</Button>}
      <StepActions pending={commit.isPending} onBack={onBack} error={commit.isError ? describeApiError(commit.error) : null}>
        <p role="status" className="m-0 self-center text-sm text-muted-foreground">{selected === 0 ? "Belum ada baris yang dipilih" : `${selected} harga dipilih`}</p>
        <OnlineButton size="lg" disabled={commit.isPending || selected === 0} onClick={save}>{commit.isPending ? "Menyimpan…" : "Simpan harga"}</OnlineButton>
      </StepActions>
    </div>
  );
}

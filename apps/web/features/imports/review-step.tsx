import type { ImportBatch, ImportRow, ImportRowStatus } from "@iuno/contracts";
import { createProblemFile } from "@iuno/domain/imports";
import { useId, useRef, useState } from "react";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { DateTime, Money, Quantity } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StepActions } from "@/components/ui/step-actions";
import { toast } from "@/components/ui/toast";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { getAllImportRows } from "@/lib/api/imports";
import { formatDate } from "@/lib/format";
import { useCommitImport, useImportRows, usePreviewImport } from "@/lib/queries/imports";
import { cn } from "@/lib/utils";
import { saveCsv, type CsvFile } from "./files";

const STATUS = {
  valid: { label: "Siap", variant: "positive" },
  duplicate: { label: "Dugaan duplikat", variant: "warning" },
  error: { label: "Bermasalah", variant: "negative" },
} as const;
const COLUMNS = ["Baris", "Waktu", "Unit", "Harga per unit", "Nominal", "Status"];
const CALCULATED = { quantity: "Unit", unitPrice: "Harga per unit", grossAmount: "Nominal" } as const;
const SHOWN_REASONS = 10;

/** Rows that the API refused, as it wrote them. */
function refusedRows(error: unknown): { rowNumber: number; message: string }[] {
  const issues = error instanceof IunoApiError ? error.problem?.errors ?? [] : [];
  return issues.flatMap(({ path: [, part, rowNumber], message }) => part === "rows" && typeof rowNumber === "number" ? [{ rowNumber, message }] : []);
}

const isExpired = (error: unknown) => error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND";

type ReviewStepProps = {
  file: CsvFile;
  batch: ImportBatch;
  onBack: () => void;
  onChecked: (batch: ImportBatch) => void;
  onImported: (batch: ImportBatch) => void;
};

export function ReviewStep({ file, batch, onBack, onChecked, onImported }: ReviewStepProps) {
  const { counts } = batch;
  const [filter, setFilter] = useState<ImportRowStatus | undefined>(undefined);
  /** Rows whose choice differs from the start: valid ones left out, duplicates added. */
  const [changed, setChanged] = useState<ReadonlyMap<number, ImportRowStatus>>(new Map());
  const rows = useImportRows(batch.id, filter);
  const commit = useCommitImport();
  const recheck = usePreviewImport();
  const attempt = useRef<{ choice: string; key: string } | null>(null);
  const [collecting, setCollecting] = useState(false);
  const items = rows.data?.pages.flatMap((page) => page.items);
  const numbersOf = (status: ImportRowStatus) => [...changed].flatMap(([rowNumber, of]) => of === status ? [rowNumber] : []).sort((a, b) => a - b);
  const [skipRows, includeDuplicates] = [numbersOf("valid"), numbersOf("duplicate")];
  const selected = counts.valid - skipRows.length + includeDuplicates.length;
  const busy = commit.isPending || recheck.isPending;
  const refused = refusedRows(commit.error);
  // Checking again is the way out when the ledger changed or the preview is gone.
  const outdated = refused.length > 0 || isExpired(commit.error) || isExpired(rows.error);

  function toggle({ rowNumber, status }: ImportRow) {
    setChanged((current) => {
      const next = new Map(current);
      if (!next.delete(rowNumber)) next.set(rowNumber, status);
      return next;
    });
  }

  function save() {
    const input = { importId: batch.id, skipRows, includeDuplicates };
    const choice = JSON.stringify(input);
    // The same choice sent again is the same change.
    if (attempt.current?.choice !== choice) attempt.current = { choice, key: crypto.randomUUID() };
    commit.mutate({ input, idempotencyKey: attempt.current.key }, { onSuccess: onImported });
  }

  const checkAgain = () => recheck.mutate(
    { input: { fileName: file.name, content: file.content, format: batch.format }, idempotencyKey: crypto.randomUUID() },
    { onSuccess: onChecked, onError: (error) => toast.error("Pemeriksaan ulang gagal", describeApiError(error)) },
  );

  async function downloadProblems() {
    setCollecting(true);
    try {
      const reasons = new Map((await getAllImportRows(batch.id, "error")).map(({ rowNumber, issues }) => [rowNumber, issues.map(({ message }) => message).join(" ")]));
      saveCsv(`bermasalah-${file.name.replace(/\.[^.]*$/, "")}.csv`, createProblemFile(file.content, file.delimiter, reasons));
    } catch (error) {
      toast.error("Daftar belum dapat diunduh", describeApiError(error));
    } finally {
      setCollecting(false);
    }
  }

  const filters: [ImportRowStatus | undefined, string, number][] = [
    [undefined, "Semua", counts.total],
    ["valid", STATUS.valid.label, counts.valid],
    ["duplicate", STATUS.duplicate.label, counts.duplicate],
    ["error", STATUS.error.label, counts.error],
  ];
  return (
    <div className="grid min-w-0 gap-5">
      <p className="m-0 text-sm leading-relaxed text-muted-foreground wrap-anywhere">{describeCounts(batch)}</p>
      <div role="group" aria-label="Tampilkan baris" className="flex flex-wrap gap-2">
        {filters.map(([status, label, count]) => (
          <Button key={label} variant={filter === status ? "secondary" : "outline"} aria-pressed={filter === status} disabled={count === 0 && filter !== status} onClick={() => setFilter(status)} className={cn(filter === status && "border-iuno-blue/45")}>{label} ({count})</Button>
        ))}
      </div>
      {counts.error > 0 && <OnlineButton variant="outline" className="justify-self-start" disabled={collecting} onClick={() => void downloadProblems()}>{collecting ? "Menyiapkan…" : "Unduh baris bermasalah"}</OnlineButton>}
      {rows.isError && !isExpired(rows.error) && <ErrorState as="h3" title="Baris belum dapat dimuat" description={describeApiError(rows.error)} retrying={rows.isFetching} onRetry={() => void (rows.isFetchNextPageError ? rows.fetchNextPage() : rows.refetch())} />}
      {items === undefined ? !rows.isError && <ContentSkeleton shape="rows" /> : (
        <div aria-busy={rows.isPlaceholderData} className={cn("transition-opacity", rows.isPlaceholderData && "opacity-60")}>
          <StackedTable label="Isi file" columns={COLUMNS}>
            {items.map((row) => <ReviewRow key={row.rowNumber} row={row} checked={row.status === "valid" ? !changed.has(row.rowNumber) : changed.has(row.rowNumber)} disabled={busy} onToggle={() => toggle(row)} />)}
          </StackedTable>
        </div>
      )}
      {rows.hasNextPage && !rows.isPlaceholderData && <Button variant="secondary" className="justify-self-center" disabled={rows.isFetchingNextPage} onClick={() => void rows.fetchNextPage()}>{rows.isFetchingNextPage ? "Memuat…" : "Muat baris berikutnya"}</Button>}
      {outdated && (
        <section role="alert" className="grid justify-items-start gap-3 rounded-xl bg-negative/10 p-4 text-sm leading-relaxed">
          <p className="m-0">{refused.length > 0 ? describeApiError(commit.error) : "Hasil pemeriksaan ini sudah lewat 24 jam. Belum ada yang disimpan."}</p>
          {refused.length > 0 && <ul className="m-0 grid list-disc gap-1 pl-5">{refused.slice(0, SHOWN_REASONS).map(({ rowNumber, message }) => <li key={rowNumber}>Baris {rowNumber}: {message}</li>)}{refused.length > SHOWN_REASONS && <li>dan {refused.length - SHOWN_REASONS} baris lain</li>}</ul>}
          <OnlineButton variant="secondary" disabled={busy} onClick={checkAgain}>{recheck.isPending ? "Memeriksa…" : "Periksa ulang file"}</OnlineButton>
        </section>
      )}
      <StepActions pending={busy} onBack={onBack} error={commit.isError && !outdated ? describeApiError(commit.error) : null}>
        <p role="status" className="m-0 self-center text-sm text-muted-foreground">{selected === 0 ? "Belum ada baris yang dipilih" : `${selected} transaksi dipilih`}</p>
        <OnlineButton size="lg" disabled={busy || selected === 0} onClick={save}>{commit.isPending ? "Menyimpan…" : "Simpan ke ledger"}</OnlineButton>
      </StepActions>
    </div>
  );
}

function describeCounts({ fileName, counts }: ImportBatch) {
  if (counts.valid + counts.duplicate === 0) return `Tidak ada baris di ${fileName} yang bisa disimpan. Baca alasannya, perbaiki filenya, lalu pilih lagi. Kalau semua tanggal atau angkanya bermasalah, coba ubah formatnya di langkah sebelumnya.`;
  const parts = [`${counts.valid} dari ${counts.total} baris di ${fileName} siap disimpan.`];
  if (counts.duplicate > 0) parts.push(`${counts.duplicate} diduga sudah tercatat dan tidak ikut disimpan, kecuali kamu mencentangnya.`);
  if (counts.error > 0) parts.push(`${counts.error} bermasalah dan dilewati.`);
  return parts.join(" ");
}

function ReviewRow({ row, checked, disabled, onToggle }: { row: ImportRow; checked: boolean; disabled: boolean; onToggle: () => void }) {
  const id = useId();
  const { rowNumber, status, transaction, duplicateOf, issues } = row;
  const label = transaction === null ? null : TYPE_LABELS[transaction.type];
  const name = transaction?.instrument?.name ?? label ?? "Tidak terbaca";
  return (
    <StackedRow>
      <StackedRowHeader>
        <div className="flex items-start gap-3">
          {status === "error"
            ? <Icon name="alert" className="mt-0.5 size-5 shrink-0 text-negative" />
            : <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={onToggle} />}
          <div className="grid min-w-0 gap-1">
            <label htmlFor={status === "error" ? undefined : id} className="text-base font-strong wrap-anywhere xl:text-sm"><span className="font-normal text-muted-foreground">{rowNumber}.</span> {name}</label>
            {transaction?.instrument && <span className="text-xs text-muted-foreground">{label}{transaction.instrument.id === null && ", instrumen baru"}</span>}
            {transaction?.notes && <span className="line-clamp-2 text-xs text-muted-foreground wrap-anywhere">{transaction.notes}</span>}
            {issues.length > 0 && <ul className="m-0 grid list-none gap-1 p-0 text-sm text-negative">{issues.map(({ field, message }) => <li key={`${field}:${message}`} className="wrap-anywhere">{message}</li>)}</ul>}
            {duplicateOf && <span className="text-sm text-warning">{"rowNumber" in duplicateOf ? `Sama dengan baris ${duplicateOf.rowNumber}.` : "Sama dengan transaksi yang sudah tercatat."}</span>}
            {transaction?.calculated && status !== "error" && <span className="text-xs text-muted-foreground">{CALCULATED[transaction.calculated]} dihitung dari isian lain.</span>}
          </div>
        </div>
      </StackedRowHeader>
      <StackedCell label="Waktu" className={cn("col-span-full", transaction === null && "hidden")}>{transaction && (transaction.hasTime ? <DateTime value={transaction.occurredAt} /> : <time dateTime={transaction.occurredAt}>{formatDate(transaction.occurredAt)}</time>)}</StackedCell>
      <StackedCell label="Unit" className={transaction?.quantity == null ? "hidden" : undefined}>{transaction?.quantity != null && <Quantity value={transaction.quantity} />}</StackedCell>
      <StackedCell label="Harga per unit" className={transaction?.unitPrice == null ? "hidden" : undefined}>{transaction?.unitPrice != null && <Money value={transaction.unitPrice} fractionDigits={8} />}</StackedCell>
      <StackedCell label="Nominal" className={transaction === null ? "hidden" : undefined}>
        {transaction && <Money value={transaction.grossAmount} className="font-strong" />}
        {transaction && [["Biaya", transaction.feeAmount], ["Pajak", transaction.taxAmount]].map(([term, amount]) => /[1-9]/.test(amount ?? "") && <span key={term} className="mt-1 block text-xs text-muted-foreground">{term} <Money value={amount} /></span>)}
      </StackedCell>
      <StackedCell label="Status"><Badge variant={STATUS[status].variant} className="xl:ml-auto">{STATUS[status].label}</Badge></StackedCell>
    </StackedRow>
  );
}

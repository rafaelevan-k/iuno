import type { ImportBatch, ImportField, ImportFormat } from "@iuno/contracts";
import { IMPORT_FIELD_LABELS, IMPORT_FIELDS, readImportFile, suggestColumns, type ImportIssue } from "@iuno/domain/imports";
import { useRef, useState } from "react";
import { OnlineButton } from "@/components/online-button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StepActions } from "@/components/ui/step-actions";
import { toast } from "@/components/ui/toast";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { useDeleteImportMapping, useImportMappings, usePreviewImport, useSaveImportMapping } from "@/lib/queries/imports";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import type { CsvFile } from "./files";
import { FormatFields, headersOf, type FormatChoice } from "./format-fields";

const NONE = "none";
const REQUIRED = new Set<ImportField>(["date", "type"]);
const HINTS: Partial<Record<ImportField, string>> = {
  type: "Beli, Jual, Setoran, Penarikan, Dividen, Kupon, Biaya, atau Pajak.",
  assetClass: "Hanya perlu untuk instrumen yang belum pernah dicatat.",
  grossAmount: "Sebelum biaya dan pajak. Boleh kosong kalau unit dan harganya ada.",
};

const FIELDS = IMPORT_FIELDS.map((name) => ({ name, label: IMPORT_FIELD_LABELS[name], hint: HINTS[name], optional: !REQUIRED.has(name) }));

/** What the API found wrong with the whole file or its columns. */
function problemsOf(error: unknown): ImportIssue[] {
  const issues = error instanceof IunoApiError ? error.problem?.errors ?? [] : [];
  return issues.flatMap(({ path, code, message }): ImportIssue[] => {
    if (code !== "custom" || path[0] !== "body") return [];
    if (path[1] === "content") return [{ field: null, message }];
    const field = IMPORT_FIELDS.find((name) => name === path[3]);
    return field === undefined ? [] : [{ field, message }];
  });
}

type MappingStepProps = {
  file: CsvFile;
  /** The choices of an earlier check of this file. */
  initial: ImportFormat | null;
  onBack: () => void;
  onChecked: (batch: ImportBatch, format: ImportFormat) => void;
};

export function MappingStep({ file, initial, onBack, onChecked }: MappingStepProps) {
  const mappings = useImportMappings().data ?? [];
  const preview = usePreviewImport();
  const saveMapping = useSaveImportMapping();
  const deleteMapping = useDeleteImportMapping();
  const headers = headersOf(file);
  const [choice, setChoice] = useState<FormatChoice<ImportField>>(() => initial ?? { columns: suggestColumns(headers), dateFormat: "", numberFormat: "id" });
  const [mappingId, setMappingId] = useState(NONE);
  const [source, setSource] = useState("");
  const [problems, setProblems] = useState<readonly ImportIssue[]>([]);
  const [dateMissing, setDateMissing] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const focusAfterRender = useFocusAfterRender();
  const chosen = mappings.find(({ id }) => id === mappingId);

  const problemOf = (field: ImportField) => problems.find((problem) => problem.field === field)?.message;

  function applyMapping(id: string) {
    setMappingId(id);
    const format = mappings.find((mapping) => mapping.id === id)?.format;
    if (format === undefined) return;
    // This file may lack a column that the source had before.
    const columns = Object.fromEntries(Object.entries(format.columns).flatMap(([field, header]) => {
      const present = headers.find((candidate) => candidate.toLowerCase() === header.toLowerCase());
      return present === undefined ? [] : [[field, present]];
    }));
    setChoice({ columns, dateFormat: format.dateFormat, numberFormat: format.numberFormat });
    setProblems([]);
    setDateMissing(false);
  }

  function showProblems(found: readonly ImportIssue[]) {
    setProblems(found);
    focusAfterRender(() => form.current?.querySelector<HTMLElement>("[aria-invalid='true']"));
  }

  function check() {
    const { columns, dateFormat, numberFormat } = choice;
    setDateMissing(dateFormat === "");
    const format: ImportFormat = { delimiter: file.delimiter, numberFormat, dateFormat: dateFormat || "DD/MM/YYYY", columns };
    // The same rules as the API has, without waiting for it.
    const read = readImportFile(file.content, format);
    if (dateFormat === "" || read.problems) return showProblems(read.problems ?? []);
    setProblems([]);
    const name = source.trim();
    if (name !== "") {
      saveMapping.mutate({ input: { source: name, format }, idempotencyKey: crypto.randomUUID() }, {
        onError: (error) => toast.error("Format belum tersimpan", describeApiError(error)),
      });
    }
    preview.mutate({ input: { fileName: file.name, content: file.content, format }, idempotencyKey: crypto.randomUUID() }, {
      onSuccess: (batch) => onChecked(batch, format),
      onError: (error) => { if (problemsOf(error).length > 0) showProblems(problemsOf(error)); },
    });
  }

  const wholeFile = problems.find(({ field }) => field === null)?.message;
  return (
    <form ref={form} noValidate className="grid gap-6" onSubmit={(event) => { event.preventDefault(); if (!preview.isPending) check(); }}>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground wrap-anywhere">Tentukan isi tiap kolom di <strong className="text-foreground">{file.name}</strong>. Kolom yang namanya jelas sudah dipilihkan.</p>
      {mappings.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Pakai format tersimpan" optional className="min-w-0 flex-1 basis-56">
            {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }) => (
              <Select value={mappingId} onValueChange={applyMapping}>
                <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Tidak memakai</SelectItem>
                  {mappings.map((mapping) => <SelectItem key={mapping.id} value={mapping.id}>{mapping.source}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </Field>
          {chosen && <OnlineButton variant="ghost" disabled={deleteMapping.isPending} onClick={() => deleteMapping.mutate({ id: chosen.id, idempotencyKey: crypto.randomUUID() }, { onSuccess: () => { setMappingId(NONE); toast.success("Format dihapus", `Format ${chosen.source} tidak lagi tersimpan.`); }, onError: (error) => toast.error("Format belum terhapus", describeApiError(error)) })}>Hapus format ini</OnlineButton>}
        </div>
      )}
      <FormatFields
        file={file}
        fields={FIELDS}
        numbers={["grossAmount", "unitPrice"]}
        choice={choice}
        dateMissing={dateMissing}
        problemOf={problemOf}
        onChange={(next, changed) => {
          setChoice(next);
          if (next.dateFormat !== "") setDateMissing(false);
          setProblems((current) => current.filter((problem) => problem.field !== changed || changed === null));
        }}
      />
      <Field label="Simpan format ini dengan nama" optional hint="Misalnya nama sekuritasmu, supaya file berikutnya tidak perlu dicocokkan lagi. Nama yang sama menggantikan yang lama.">
        {(control) => <Input {...control} maxLength={80} autoComplete="off" value={source} onChange={(event) => setSource(event.target.value)} />}
      </Field>
      <StepActions pending={preview.isPending} onBack={onBack} error={wholeFile ?? (preview.isError && problemsOf(preview.error).length === 0 ? describeApiError(preview.error) : null)}>
        <OnlineButton type="submit" size="lg" disabled={preview.isPending}>{preview.isPending ? "Memeriksa…" : "Periksa file"}</OnlineButton>
      </StepActions>
    </form>
  );
}

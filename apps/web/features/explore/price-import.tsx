"use client";

import type { PreviewPriceImport, PriceImportField, PriceImportPreview, PriceImportResult } from "@iuno/contracts";
import { suggestColumns } from "@iuno/domain/imports";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StepActions } from "@/components/ui/step-actions";
import { FileStep } from "@/features/imports/file-step";
import type { CsvFile } from "@/features/imports/files";
import { FormatFields, headersOf, type FormatChoice } from "@/features/imports/format-fields";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { useInstrument } from "@/lib/queries/instruments";
import { usePreviewPriceImport } from "@/lib/queries/prices";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";
import { PriceImportReview } from "./price-import-review";

const FIELDS = [
  { name: "date", label: "Tanggal", optional: false },
  { name: "unitPrice", label: "Harga/NAB", optional: false },
  { name: "instrumentSymbol", label: "Kode instrumen", optional: true, hint: undefined },
  { name: "instrumentName", label: "Nama instrumen", optional: true, hint: undefined },
] satisfies { name: PriceImportField; label: string; optional: boolean; hint?: string | undefined }[];

type Choice = FormatChoice<PriceImportField> & { source: string };
type Problems = Partial<Record<PriceImportField | "source" | "dateFormat" | "file", string>>;

/** What the API found wrong with the whole file or its columns. */
function problemsOf(error: unknown): Problems {
  const issues = error instanceof IunoApiError ? error.problem?.errors ?? [] : [];
  return Object.fromEntries(issues.flatMap(({ path: [part, first, , column], code, message }) => part !== "body" || code !== "custom" ? [] : first === "content" ? [["file", message]] : column === undefined ? [] : [[column, message]]));
}

const suggest = (file: CsvFile, known: boolean): Choice => {
  const { date, unitPrice, instrumentSymbol, instrumentName } = suggestColumns(headersOf(file));
  const columns = { date, unitPrice, ...(known ? {} : { instrumentSymbol, instrumentName }) };
  return { columns: Object.fromEntries(Object.entries(columns).filter(([, header]) => header !== undefined)), dateFormat: "", numberFormat: "id", source: "" };
};

type FormatStepProps = { file: CsvFile; instrumentId: string | undefined; initial: Choice | null; onBack: () => void; onChecked: (request: PreviewPriceImport, preview: PriceImportPreview, choice: Choice) => void };

function FormatStep({ file, instrumentId, initial, onBack, onChecked }: FormatStepProps) {
  const [choice, setChoice] = useState<Choice>(() => initial ?? suggest(file, instrumentId !== undefined));
  const [problems, setProblems] = useState<Problems>({});
  const preview = usePreviewPriceImport();
  const form = useRef<HTMLFormElement>(null);
  const focusAfterRender = useFocusAfterRender();

  function show(found: Problems) {
    setProblems(found);
    focusAfterRender(() => form.current?.querySelector<HTMLElement>("[aria-invalid='true']"));
  }
  function check() {
    const { columns, dateFormat, numberFormat } = choice;
    const source = choice.source.trim();
    const found: Problems = {
      ...(dateFormat === "" ? { dateFormat: "Pilih" } : {}),
      ...(source.length < 2 ? { source: "Tulis dari mana harga ini, misalnya situs manajer investasi." } : {}),
      ...(columns.date === undefined ? { date: "Pilih kolom untuk Tanggal." } : {}),
      ...(columns.unitPrice === undefined ? { unitPrice: "Pilih kolom untuk Harga/NAB." } : {}),
      ...(instrumentId === undefined && columns.instrumentSymbol === undefined && columns.instrumentName === undefined ? { instrumentName: "Pilih kolom untuk kode atau nama instrumen." } : {}),
    };
    if (dateFormat === "" || Object.keys(found).length > 0) return show(found);
    setProblems({});
    const request: PreviewPriceImport = { content: file.content, source, ...(instrumentId === undefined ? {} : { instrumentId }), format: { delimiter: file.delimiter, numberFormat, dateFormat, columns } };
    preview.mutate(request, { onSuccess: (result) => onChecked(request, result, choice), onError: (error) => show(problemsOf(error)) });
  }

  return (
    <form ref={form} noValidate className="grid gap-6" onSubmit={(event) => { event.preventDefault(); if (!preview.isPending) check(); }}>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground wrap-anywhere">Tentukan isi tiap kolom di <strong className="text-foreground">{file.name}</strong>. Kolom yang namanya jelas sudah dipilihkan.</p>
      <Field label="Sumber harga" hint="Tampil di sebelah tiap harga, misalnya situs manajer investasi." error={problems.source}>
        {(props) => <Input {...props} maxLength={200} autoComplete="off" value={choice.source} onChange={(event) => { setChoice({ ...choice, source: event.target.value }); setProblems((current) => ({ ...current, source: undefined })); }} />}
      </Field>
      <FormatFields
        file={file}
        // One instrument needs no column that names it.
        fields={instrumentId === undefined ? FIELDS : FIELDS.slice(0, 2)}
        numbers={["unitPrice"]}
        choice={choice}
        dateMissing={problems.dateFormat !== undefined && choice.dateFormat === ""}
        problemOf={(name) => problems[name]}
        onChange={(next, changed) => {
          setChoice({ ...choice, ...next });
          if (changed !== null) setProblems((current) => ({ ...current, [changed]: undefined }));
        }}
      />
      <StepActions pending={preview.isPending} onBack={onBack} error={problems.file ?? (preview.isError && Object.keys(problemsOf(preview.error)).length === 0 ? describeApiError(preview.error) : null)}>
        <Button type="submit" size="lg" disabled={preview.isPending}>{preview.isPending ? "Memeriksa…" : "Periksa file"}</Button>
      </StepActions>
    </form>
  );
}

type Stage =
  | { step: "file" }
  | { step: "format"; file: CsvFile; choice: Choice | null }
  | { step: "review"; file: CsvFile; choice: Choice; request: PreviewPriceImport; preview: PriceImportPreview }
  | { step: "done"; result: PriceImportResult };
const STEPS = { file: "Pilih file", format: "Cocokkan kolom", review: "Periksa hasil", done: "Selesai" } as const;
const ORDER = Object.keys(STEPS) as (keyof typeof STEPS)[];

/** From a file to stored prices. Nothing is saved before the last button. `?instrument=` makes the whole file about one instrument. */
export function PriceImport() {
  const wanted = z.uuid().safeParse(useSearchParams().get("instrument")).data;
  const instrument = useInstrument(wanted ?? "", { enabled: wanted !== undefined }).data;
  const [stage, setStage] = useState<Stage>({ step: "file" });
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef<Stage["step"]>("file");
  useEffect(() => {
    // The button that led here is gone, so the focus goes to what replaced it.
    if (shown.current !== stage.step) heading.current?.focus();
    shown.current = stage.step;
  }, [stage.step]);
  const back = wanted === undefined ? "/explore" : `/explore/${wanted}`;

  return (
    <div className="grid gap-8">
      <header className="grid justify-items-start gap-3">
        <Link href={back} className="inline-flex min-h-touch items-center gap-2 text-sm text-iuno-blue-soft underline-offset-4 hover:underline"><Icon name="chevron" className="size-4 rotate-180" />{wanted === undefined ? "Jelajahi" : instrument?.name ?? "Instrumen"}</Link>
        <h1 className="m-0 font-display text-[clamp(36px,4vw,50px)] leading-tight font-normal tracking-display">Impor harga</h1>
        <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground wrap-anywhere">{wanted === undefined ? "Masukkan harga atau NAB banyak instrumen sekaligus dari file CSV. Instrumennya harus sudah ada di katalog." : <>Masukkan riwayat harga atau NAB dari file CSV. Semua baris dianggap milik {instrument?.name ?? "instrumen ini"}.</>}</p>
      </header>
      <section aria-labelledby="price-import" className="grid min-w-0 gap-5 rounded-xl border border-border bg-panel p-4 xs:p-5 sm:p-6">
        <div className="grid gap-1">
          <p className="m-0 text-xs text-muted-foreground">Langkah {ORDER.indexOf(stage.step) + 1} dari {ORDER.length}</p>
          <h2 id="price-import" ref={heading} tabIndex={-1} className="m-0 font-display text-xl font-normal tracking-title outline-none">{STEPS[stage.step]}</h2>
        </div>
        {stage.step === "file" && (
          <FileStep onOpened={(file) => setStage({ step: "format", file, choice: null })}>
            <p className="m-0 text-sm leading-relaxed text-muted-foreground">Baris pertama berisi judul kolom, misalnya Tanggal dan NAB.{wanted === undefined && " Tambahkan kolom kode atau nama instrumennya."}</p>
          </FileStep>
        )}
        {stage.step === "format" && <FormatStep file={stage.file} instrumentId={wanted} initial={stage.choice} onBack={() => setStage({ step: "file" })} onChecked={(request, preview, choice) => setStage({ step: "review", file: stage.file, choice, request, preview })} />}
        {stage.step === "review" && <PriceImportReview file={stage.request} preview={stage.preview} onBack={() => setStage({ step: "format", file: stage.file, choice: stage.choice })} onImported={(result) => setStage({ step: "done", result })} />}
        {stage.step === "done" && (
          <div className="grid gap-5">
            <p role="status" className="m-0 text-sm leading-relaxed"><strong className="text-positive">{stage.result.storedCount} harga disimpan.</strong>{stage.result.unchangedCount > 0 && ` ${stage.result.unchangedCount} sudah tercatat sebelumnya.`}{stage.result.skippedCount > 0 && ` ${stage.result.skippedCount} dilewati.`}</p>
            <div className="flex flex-wrap gap-3"><Button asChild><Link href={back}>{wanted === undefined ? "Buka Jelajahi" : "Lihat instrumen"}</Link></Button><Button variant="secondary" onClick={() => setStage({ step: "file" })}>Impor file lain</Button></div>
          </div>
        )}
      </section>
    </div>
  );
}

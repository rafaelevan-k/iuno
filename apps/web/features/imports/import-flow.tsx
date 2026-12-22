"use client";

import type { ImportBatch, ImportFormat } from "@iuno/contracts";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { IMPORT_TEMPLATE_URL } from "@/lib/api/imports";
import { FileStep } from "./file-step";
import type { CsvFile } from "./files";
import { MappingStep } from "./mapping-step";
import { ReviewStep } from "./review-step";

type Stage =
  | { step: "file" }
  | { step: "mapping"; file: CsvFile; format: ImportFormat | null }
  | { step: "review"; file: CsvFile; format: ImportFormat; batch: ImportBatch }
  | { step: "done"; batch: ImportBatch };

const STEPS = { file: "Pilih file", mapping: "Cocokkan kolom", review: "Periksa hasil", done: "Selesai" } as const;
const ORDER = Object.keys(STEPS) as (keyof typeof STEPS)[];

/**
 * From a file to transactions in the ledger. Nothing is saved before the last
 * button of the review, so leaving earlier is always safe. Its titles are `h3`.
 */
export function ImportFlow({ afterImport }: { /** Where to go next, beside importing another file. */ afterImport?: React.ReactNode }) {
  const [stage, setStage] = useState<Stage>({ step: "file" });
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(stage.step);
  useEffect(() => {
    // The button that led here is gone, so the focus goes to what replaced it.
    if (shown.current !== stage.step) heading.current?.focus();
    shown.current = stage.step;
  }, [stage.step]);
  const position = ORDER.indexOf(stage.step);

  return (
    <div className="grid min-w-0 gap-5">
      <div className="grid gap-1">
        <p className="m-0 text-xs text-muted-foreground">Langkah {position + 1} dari {ORDER.length}</p>
        <h3 ref={heading} tabIndex={-1} className="m-0 font-display text-xl font-normal tracking-title outline-none">{STEPS[stage.step]}</h3>
      </div>
      {stage.step === "file" && (
        <FileStep onOpened={(file) => setStage({ step: "mapping", file, format: null })}>
          <div className="grid justify-items-start gap-2">
            <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum punya file? Isi template Iuno. File dari sekuritas juga bisa dipakai; kolomnya kamu cocokkan di langkah berikutnya.</p>
            <Button asChild variant="outline"><a href={IMPORT_TEMPLATE_URL} download>Unduh template</a></Button>
          </div>
        </FileStep>
      )}
      {stage.step === "mapping" && (
        <MappingStep
          file={stage.file}
          initial={stage.format}
          onBack={() => setStage({ step: "file" })}
          onChecked={(batch, format) => setStage({ step: "review", file: stage.file, format, batch })}
        />
      )}
      {stage.step === "review" && (
        <ReviewStep
          // A new check starts with new choices.
          key={stage.batch.id}
          file={stage.file}
          batch={stage.batch}
          onBack={() => setStage({ step: "mapping", file: stage.file, format: stage.format })}
          onChecked={(batch) => setStage({ ...stage, batch })}
          onImported={(batch) => setStage({ step: "done", batch })}
        />
      )}
      {stage.step === "done" && (
        <div className="grid gap-5">
          <p role="status" className="m-0 text-sm leading-relaxed"><strong className="text-positive">{stage.batch.importedCount} transaksi disimpan</strong> dari {stage.batch.fileName}. Kalau ternyata keliru, impor ini bisa dibatalkan seluruhnya dari riwayat impor di halaman Impor transaksi.</p>
          <div className="flex flex-wrap gap-3">{afterImport}<Button variant="secondary" onClick={() => setStage({ step: "file" })}>Impor file lain</Button></div>
        </div>
      )}
    </div>
  );
}

import { useId, useState } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { cn } from "@/lib/utils";
import { openCsvFile, type CsvFile } from "./files";

/** `children` helps somebody who has no file yet. */
export function FileStep({ onOpened, children }: { onOpened: (file: CsvFile) => void; children?: React.ReactNode }) {
  const id = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function open(file: File | undefined) {
    if (file === undefined || opening) return;
    setOpening(true);
    setProblem(null);
    const opened = await openCsvFile(file);
    setOpening(false);
    if ("problem" in opened) setProblem(opened.problem);
    else onOpened(opened);
  }

  return (
    <div className="grid gap-5">
      <p id={`${id}-hint`} className="m-0 text-sm leading-relaxed text-muted-foreground">File CSV, paling besar 2 MB dan 5.000 baris. Isinya diperiksa dulu; belum ada yang disimpan sampai kamu menyetujuinya.</p>
      <div
        className={cn("relative grid justify-items-center gap-2 rounded-xl border border-dashed border-input px-6 py-10 text-center transition-colors focus-within:border-iuno-blue focus-within:ring-3 focus-within:ring-ring/50", dragging && "border-iuno-blue bg-iuno-blue/8")}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); void open(event.dataTransfer.files[0]); }}
      >
        <IconDisc icon="upload" tone="default" className="mb-2 size-14 [&_svg]:size-6" />
        <label htmlFor={id} className="text-lg font-strong">{opening ? "Membuka file…" : "Pilih file CSV"}</label>
        <p className="m-0 text-xs text-muted-foreground">atau seret ke sini</p>
        {/* Covers the whole area, so pressing anywhere opens the file dialog. */}
        <input
          id={id}
          type="file"
          accept=".csv,.txt,.tsv,text/csv"
          disabled={opening}
          aria-invalid={problem !== null}
          aria-describedby={problem === null ? `${id}-hint` : `${id}-problem ${id}-hint`}
          className="absolute inset-0 cursor-pointer opacity-0"
          onChange={(event) => {
            void open(event.target.files?.[0]);
            // Choosing the same file again, once it is corrected, must count as a change.
            event.target.value = "";
          }}
        />
      </div>
      {problem !== null && <p id={`${id}-problem`} role="alert" className="m-0 text-sm text-negative">{problem}</p>}
      {children}
    </div>
  );
}

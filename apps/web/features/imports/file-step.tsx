import { useId, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { IMPORT_TEMPLATE_URL } from "@/lib/api/imports";
import { cn } from "@/lib/utils";
import { openCsvFile, type CsvFile } from "./files";

export function FileStep({ onOpened }: { onOpened: (file: CsvFile) => void }) {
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
        className={cn("relative grid justify-items-center gap-2 rounded-xl border border-dashed border-input p-6 text-center transition-colors focus-within:border-iuno-blue focus-within:ring-3 focus-within:ring-ring/50", dragging && "border-iuno-blue bg-iuno-blue/8")}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); void open(event.dataTransfer.files[0]); }}
      >
        <Icon name="upload" className="size-6 text-iuno-blue-soft" />
        <label htmlFor={id} className="text-sm font-strong">{opening ? "Membuka file…" : "Pilih file CSV"}</label>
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
      <div className="grid justify-items-start gap-2">
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">Belum punya file? Isi template Iuno. File dari sekuritas juga bisa dipakai; kolomnya kamu cocokkan di langkah berikutnya.</p>
        <Button asChild variant="outline"><a href={IMPORT_TEMPLATE_URL} download>Unduh template</a></Button>
      </div>
    </div>
  );
}

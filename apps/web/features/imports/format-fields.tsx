import type { ImportFormat } from "@iuno/contracts";
import { Field } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CsvFile } from "./files";

const NONE = "none";
const DATE_FORMATS: Record<ImportFormat["dateFormat"], string> = {
  "DD/MM/YYYY": "Hari/bulan/tahun (31/12/2026)",
  "YYYY-MM-DD": "Tahun-bulan-hari (2026-12-31)",
  "MM/DD/YYYY": "Bulan/hari/tahun (12/31/2026)",
};
const NUMBER_FORMATS: Record<ImportFormat["numberFormat"], string> = { id: "Indonesia (1.234,56)", en: "Internasional (1,234.56)" };

/** How to read a file. The date format stays empty until somebody chooses it. */
export type FormatChoice<Name extends string> = {
  columns: Partial<Record<Name, string>>;
  dateFormat: ImportFormat["dateFormat"] | "";
  numberFormat: ImportFormat["numberFormat"];
};

/** Two columns with one name cannot be told apart, and a column without a name cannot be chosen. */
export const headersOf = (file: CsvFile) => [...new Set(file.headers.filter(Boolean))];

type FormatFieldsProps<Name extends string> = {
  file: CsvFile;
  /** What a column can hold, in this order. */
  fields: readonly { name: Name; label: string; hint?: string | undefined; optional: boolean }[];
  /** The columns with numbers; the first one chosen gives the examples. */
  numbers: readonly Name[];
  choice: FormatChoice<Name>;
  onChange: (choice: FormatChoice<Name>, changed: Name | null) => void;
  dateMissing: boolean;
  problemOf: (name: Name) => string | undefined;
};

type SelectorProps = { id: string; "aria-invalid"?: boolean | undefined; "aria-describedby"?: string | undefined };

/** Which column holds what, and how its dates and numbers are written. `date` is one of the fields. */
export function FormatFields<Name extends string>({ file, fields, numbers, choice, onChange, dateMissing, problemOf }: FormatFieldsProps<Name>) {
  const { columns, dateFormat, numberFormat } = choice;
  const headers = headersOf(file);
  const sampleOf = (header: string | undefined) => {
    const index = header === undefined ? -1 : file.headers.indexOf(header);
    const values = [...new Set(file.samples.map((cells) => cells[index] ?? "").filter(Boolean))].slice(0, 3);
    return values.length === 0 ? null : `Contoh: ${values.join(" · ")}`;
  };
  function choose(name: Name, header: string) {
    const next = { ...columns };
    delete next[name];
    onChange({ ...choice, columns: header === NONE ? next : { ...next, [name]: header } }, name);
  }

  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Format tanggal" hint={sampleOf(columns["date" as Name]) ?? "Iuno tidak menebaknya, karena 03/04/2026 bisa berarti dua tanggal."} error={dateMissing ? "Pilih format tanggal di file ini." : undefined}>
          {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }: SelectorProps) => (
            <Select value={dateFormat} onValueChange={(value) => onChange({ ...choice, dateFormat: value as ImportFormat["dateFormat"] }, null)}>
              <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy}><SelectValue placeholder="Pilih format" /></SelectTrigger>
              <SelectContent>{Object.entries(DATE_FORMATS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Format angka" hint={sampleOf(columns[numbers.find((name) => columns[name] !== undefined) ?? "" as Name]) ?? "Hanya menentukan angka yang bisa dibaca dua cara, seperti 1.234."}>
          {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }: SelectorProps) => (
            <Select value={numberFormat} onValueChange={(value) => onChange({ ...choice, numberFormat: value as ImportFormat["numberFormat"] }, null)}>
              <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy}><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(NUMBER_FORMATS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </Field>
      </div>
      <fieldset className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <legend className="mb-4 p-0 text-sm font-strong">Kolom di file</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          {fields.map(({ name, label, hint, optional }) => (
            <Field key={name} label={label} optional={optional} hint={[hint, sampleOf(columns[name])].filter(Boolean).join(" ") || undefined} error={problemOf(name)}>
              {({ id, "aria-invalid": invalid, "aria-describedby": describedBy }: SelectorProps) => (
                <Select value={columns[name] ?? NONE} onValueChange={(value) => choose(name, value)}>
                  <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={describedBy}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Tidak ada di file</SelectItem>
                    {headers.map((header) => <SelectItem key={header} value={header}>{header}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </Field>
          ))}
        </div>
      </fieldset>
    </>
  );
}

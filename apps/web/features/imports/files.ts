import { MAX_IMPORT_BYTES } from "@iuno/contracts";
import { detectDelimiter, readImportHeader, type CsvDelimiter } from "@iuno/domain/imports";

/** A file whose columns can be read. */
export type CsvFile = Readonly<{ name: string; content: string; delimiter: CsvDelimiter; headers: readonly string[]; samples: readonly (readonly string[])[] }>;

/** Spreadsheets save CSV as UTF-8, UTF-16, or in the old encoding of Windows. */
function decode(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes.slice(0, 2));
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export async function openCsvFile(file: File): Promise<CsvFile | { problem: string }> {
  if (file.size > MAX_IMPORT_BYTES) return { problem: "File ini lebih dari 2 MB. Pecah menjadi beberapa file." };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { problem: "File ini tidak bisa dibuka. Tutup dulu di aplikasi lain, lalu pilih lagi." };
  }
  const content = decode(bytes);
  if (content.trim() === "") return { problem: "File ini kosong." };
  if (content.includes("\0") || content.startsWith("PK\u0003") || content.startsWith("%PDF")) return { problem: "Ini bukan file CSV. Buka di Excel atau Google Sheets, lalu simpan sebagai CSV." };
  const delimiter = detectDelimiter(content);
  const header = readImportHeader(content, delimiter);
  if (header === null || header.headers.filter(Boolean).length < 2) return { problem: "Judul kolomnya tidak ditemukan. Baris pertama harus berisi judul seperti Tanggal, Jenis, dan Nominal." };
  return { name: file.name.slice(-200), content, delimiter, headers: header.headers, samples: header.samples };
}

/** Lets the browser save text as a file. The mark at the start makes Excel read it as UTF-8. */
export function saveCsv(name: string, content: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  // The download has started by then, and the text is not kept in memory.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

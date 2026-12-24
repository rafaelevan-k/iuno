import type { WordingCode } from "./wording.js";

export type ViolationCode =
  /** Not in the shape that was asked for; nothing else is checked then. */
  | "schema"
  /** Not what Iuno decided. */
  | "action_changed" | "confidence_changed" | "allocation_changed"
  /** About something that is not in the data, or silent about something that is. */
  | "unknown_instrument" | "unknown_name" | "unknown_fact" | "unknown_finding" | "missing_finding"
  /** The proof is about something else, or there is none. */
  | "unrelated_fact" | "no_evidence"
  /** A holding is discussed without saying what would end the reason to hold it. */
  | "missing_watch_for"
  /** No fact has this number; or another fact, another unit, another sign, or another instrument does. */
  | "unknown_number" | "uncited_number" | "wrong_unit" | "wrong_direction" | "wrong_subject"
  | WordingCode;

/** For a model that gets a second chance. */
export const VIOLATION_MEANINGS: Readonly<Record<ViolationCode, string>> = {
  schema: "Bentuk jawabannya tidak sesuai skema.",
  action_changed: "\"action\" harus sama dengan di data.",
  confidence_changed: "\"confidence.level\" harus sama dengan di data.",
  allocation_changed: "Alokasi harus sama persis dengan di data: instrumen, \"amount\", dan \"quantity\".",
  unknown_instrument: "Instrumen ini tidak boleh dipakai di sini.",
  unknown_name: "Nama atau aset ini tidak ada di data.",
  unknown_fact: "Fakta ini tidak ada di data.",
  unknown_finding: "Kode ini tidak ada di \"findings\" untuk bagian ini.",
  missing_finding: "Temuan dengan kode ini belum dibahas.",
  unrelated_fact: "Fakta yang disebut tidak berkaitan dengan temuannya.",
  no_evidence: "Jawabannya belum menyebut buktinya di \"refs\", dan \"missing\" juga kosong.",
  missing_watch_for: "\"watchFor\" wajib diisi untuk pertanyaan tentang kepemilikan.",
  unknown_number: "Angka ini tidak ada di fakta yang disebut pada butir ini.",
  uncited_number: "Angka ini milik fakta yang tidak disebut pada butir ini.",
  wrong_unit: "Angka ini memakai satuan yang salah.",
  wrong_direction: "Arah naik atau turunnya salah atau tidak disebut.",
  wrong_subject: "Angka ini milik instrumen atau kelas aset lain.",
  promise: "Tidak boleh menjanjikan hasil atau keamanan.",
  forecast: "Tidak boleh memperkirakan harga atau hasil.",
  order: "Tidak boleh menyuruh membeli atau menjual.",
  advice: "Tidak boleh menyarankan membeli, menjual, menambah, atau menahan. Jelaskan pertimbangannya saja.",
  instruction: "Tidak boleh berisi perintah, tautan, atau hal di luar penjelasan.",
  leaked_name: "Kode, \"ref\", nama isian, dan tanda format tidak boleh ditulis di dalam teks.",
};

export type Violation = Readonly<{
  code: ViolationCode;
  /** Where in the answer, such as "reasons.0.text". */
  at: string;
  /** The words of the answer that it is about. Comes from a model, so it does not belong in a log. */
  found: string | null;
}>;

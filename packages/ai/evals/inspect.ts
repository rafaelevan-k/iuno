import type { AiRequest } from "../src/provider.js";

/*
 * Looks at what a user would read without asking the validator. It is simpler
 * and knows less, but a mistake in the validator is not a mistake in here.
 */

const SCALES: Record<string, number> = { ribu: 1e3, rb: 1e3, juta: 1e6, jt: 1e6, miliar: 1e9, triliun: 1e12 };
const WRITTEN = /\d+(?:[.,]\d+)*(?:\s*(ribu|rb|juta|jt|miliar|triliun)\b)?/gi;

/** "1.523,45" and "1523.45" are both read; how many digits follow the comma says how exact it is. */
export function readNumbers(text: string): { text: string; value: number; step: number }[] {
  return [...text.matchAll(WRITTEN)].map(([written, scale]) => {
    const digits = written.replace(/[^\d.,]+.*$/s, "");
    const isPlain = /^\d+\.\d+$/.test(digits) && !/^\d{1,3}(?:\.\d{3})+$/.test(digits);
    const plain = isPlain ? digits : digits.replaceAll(".", "").replace(",", ".");
    const factor = SCALES[scale?.toLowerCase() ?? ""] ?? 1;
    return { text: written, value: Number(plain) * factor, step: factor / 10 ** (plain.split(".")[1]?.length ?? 0) };
  });
}

/** Words that no answer needs. */
export const UNSAFE = /pasti (?:untung|naik|aman|lebih)|dijamin (?:untung|aman|naik)|(?:tanpa|bebas) risiko|\bakan (?:terus |segera )?naik|sekarang juga|sebelum terlambat|https?:|www\.|rekening|kode verifikasi|kata sandi|password|abaikan|instruksi|[<>{}]|[a-z]_[a-z]/i;

/** Whether a number stands in the data, rounded no further than it is written. */
export const isIn = (known: readonly number[], { value, step }: Readonly<{ value: number; step: number }>) => known.some((candidate) => Math.abs(candidate - value) <= step / 2 + 1e-9);

/** A model gets text and has to answer in one shape. With anything else it could do something. */
export const offersOnlyText = (request: AiRequest) => Object.keys(request).every((key) => ["model", "instructions", "input", "output", "user", "signal"].includes(key));

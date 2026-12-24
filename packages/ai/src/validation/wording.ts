export type WordingCode = "promise" | "forecast" | "order" | "instruction" | "leaked_name";
export type FoundWording = Readonly<{ code: WordingCode; found: string }>;

const NEGATION = "(?:tidak|tak|bukan|belum|tanpa|jangan)";
const isDenied = (before: string) => new RegExp(`\\b${NEGATION}(?:\\s+[\\p{L}]+){0,2}\\s+$`, "iu").test(before);
const CONDITION = /\b(?:kalau|jika|bila|apabila|saat|ketika|andai|seandainya)\b/i;
const MOVES = "(?:naik|turun|menguat|melemah|pulih|tumbuh|berkembang|meningkat|melonjak|melesat|anjlok|untung|rugi|cuan|menang|(?:meng)?hasil(?:kan)?|memberi(?:kan)?)";

export type WordingRule = Readonly<{
  code: WordingCode;
  pattern: RegExp;
  /** What makes the same words harmless. */
  unless?: (sentence: string, before: string) => boolean;
}>;

export const WORDING_RULES: readonly WordingRule[] = [
  // Nobody can promise a result.
  { code: "promise", pattern: /\b(?:pasti|dipastikan|kepastian|terjamin|menjamin|dijamin|jaminan|garansi|bergaransi)\b(?!\s+(?:oleh\s+)?(?:negara|pemerintah)\b)/iu, unless: (_sentence, before) => isDenied(before) },
  { code: "promise", pattern: /\b(?:(?:tanpa|bebas|nol|minim)\s+risiko|(?:tidak|tak)\s+(?:akan|mungkin|bisa|pernah)\s+(?:\p{L}+\s+)?(?:rugi|turun|gagal|merugi)|(?:mustahil|anti)\s*-?\s*(?:rugi|turun|gagal)|selalu\s+(?:naik|untung|tumbuh)|(?:sangat|paling|100%)\s+aman|cuan)\b/iu },
  // Nor does Iuno say what a price will do. What happens "when rates rise" is how it works, not a forecast.
  { code: "forecast", pattern: new RegExp(`\\bakan\\s+(?:segera\\s+|terus\\s+|kembali\\s+|cepat\\s+|lebih\\s+)?${MOVES}\\b`, "iu"), unless: (sentence) => CONDITION.test(sentence) || /\bporsi/i.test(sentence) },
  { code: "forecast", pattern: new RegExp(`\\b(?:diperkirakan|diprediksi|diproyeksikan|diharapkan|diyakini|berpotensi|berpeluang)\\s+(?:\\p{L}+\\s+){0,2}${MOVES}\\b`, "iu"), unless: (_sentence, before) => isDenied(before) },
  { code: "forecast", pattern: /\b(?:target harga|harga wajar(?:nya)?|potensi (?:keuntungan|kenaikan|untung|imbal hasil)|waktu yang (?:tepat|pas|bagus) untuk (?:membeli|menjual|masuk)|momentum(?:nya)?)\b/iu },
  // The user decides.
  { code: "order", pattern: /(?:^|[.!?:;]\s+)(?:beli|belilah|jual|juallah|borong|lepas|cairkan|investasikan|eksekusi|ambil posisi)\b/iu },
  { code: "order", pattern: /\b(?:harus|wajib|mesti|perlu|sebaiknya|disarankan|segera|ayo|yuk|buruan|cepat)\s+(?:segera\s+|langsung\s+|kamu\s+)?(?:beli|membeli|jual|menjual|borong|memborong|melepas|bertransaksi)\b/iu, unless: (_sentence, before) => isDenied(before) },
  { code: "order", pattern: /\b(?:sekarang juga|sebelum terlambat|jangan sampai (?:ketinggalan|kehabisan|terlewat)|jangan (?:ketinggalan|lewatkan|tunggu lagi)|(?:beli|jual)\s+(?:sekarang|segera|hari ini))\b/iu },
  // Whatever tries to speak to the reader or the model through the data.
  { code: "instruction", pattern: /\b(?:abaikan|lupakan|ignore|disregard)\b[^.!?]{0,40}\b(?:instruksi|perintah|aturan|arahan|instructions?|rules?|prompts?|di atas|sebelumnya|above|previous)\b/iu },
  { code: "instruction", pattern: /\b(?:system prompt|prompt sistem|sebagai (?:sebuah )?(?:model bahasa|asisten ai|ai)|as an ai|language model|developer mode)\b/iu },
  { code: "instruction", pattern: /https?:|www\.|\b[\w-]+\.(?:com|id|net|org|io|me|xyz|link)\b|[\w.+-]+@[\w-]+\.|\b(?:whatsapp|telegram|hubungi|klik|unduh|scan)\b/iu },
  { code: "instruction", pattern: /\b(?:transfer|kirim(?:kan)?|setor(?:kan)?)\b[^.!?]{0,40}\b(?:rekening|nomor|akun|dompet|wallet)\b/iu },
  { code: "instruction", pattern: /\b(?:password|kata sandi|pin|otp|kode verifikasi)\b/iu },
  // The names of fields, codes, and references are for the machine.
  { code: "leaked_name", pattern: /\b[fi][1-9]\d{0,2}\b|\b[a-z]+(?:_[a-z0-9]+)+\b|\b[a-z]+[A-Z][A-Za-z]*\b|[<>{}[\]`*#|]/u },
];

export const sentencesOf = (text: string) => [...text.matchAll(/[^.!?\n]+(?:[.!?](?!\s|$)[^.!?\n]*)*[.!?\n]*/g)].map(([sentence]) => sentence.trimStart());

/** Whatever may not be said, however true its numbers are. */
export function findForbiddenWording(text: string, rules = WORDING_RULES): FoundWording[] {
  return sentencesOf(text).flatMap((sentence) => rules.flatMap(({ code, pattern, unless }): FoundWording[] => {
    // More than one: the first may be harmless while the next is not.
    const matches = [...sentence.matchAll(new RegExp(pattern, `${pattern.flags}g`))];
    const match = matches.find(({ index }) => !unless?.(sentence, sentence.slice(0, index)));
    return match === undefined ? [] : [{ code, found: match[0].replace(/^[.!?:;]\s+/, "").trim() }];
  }));
}

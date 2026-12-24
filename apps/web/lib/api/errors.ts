import { IunoApiError, type ApiErrorCode } from "./client";

const UNEXPECTED = "Terjadi kendala tak terduga. Coba lagi beberapa saat.";
const SERVER_DOWN = "Layanan Iuno sedang tidak tersedia. Coba lagi beberapa saat.";

const MESSAGES: Record<ApiErrorCode, string> = {
  NETWORK: "API Iuno belum dapat dijangkau. Pastikan backend berjalan lalu coba lagi.",
  TIMEOUT: "Server terlalu lama menjawab. Coba lagi; mengirim ulang perubahan yang sama tidak mencatatnya dua kali.",
  INVALID_RESPONSE: "Jawaban server tidak dikenali. Muat ulang halaman ini untuk memakai versi terbaru.",
  AUTHENTICATION_REQUIRED: "Kamu perlu masuk dulu untuk melihat data ini.",
  REAUTHENTICATION_REQUIRED: "Demi keamanan, masuk lagi dulu untuk melanjutkan tindakan ini.",
  CONSENT_REQUIRED: "Fitur ini membutuhkan persetujuanmu lebih dulu.",
  CORS_ORIGIN_DENIED: "Alamat halaman ini tidak diizinkan mengakses API Iuno.",
  RATE_LIMIT_EXCEEDED: "Terlalu banyak permintaan.",
  VALIDATION_ERROR: "Ada isian yang belum sesuai. Periksa lagi lalu kirim ulang.",
  MALFORMED_JSON: "Ada isian yang belum sesuai. Periksa lagi lalu kirim ulang.",
  PAYLOAD_TOO_LARGE: "File atau isian ini terlalu besar.",
  INVALID_CURSOR: "Daftar ini sudah berubah. Muat ulang dari awal.",
  RESOURCE_NOT_FOUND: "Data ini tidak ditemukan atau sudah dibatalkan.",
  ROUTE_NOT_FOUND: "Fitur ini belum tersedia di server.",
  PRECONDITION_FAILED: "Data ini sudah diubah dari tempat lain. Tampilan sudah diperbarui; buka lagi lalu ulangi perubahanmu.",
  PORTFOLIO_CONFLICT: "Perubahan ini bertentangan dengan transaksi lain di ledger.",
  REVIEW_CONFLICT: "Tinjauan ini sudah selesai, jadi tanggalnya tidak bisa dipindah lagi.",
  SIGNAL_CONFLICT: "Pola yang lebih baru sudah ditemukan, jadi yang lama ini tidak bisa dipakai lagi.",
  JOB_CONFLICT: "Permintaan ini sudah berubah status. Muat ulang halaman untuk melihat yang terbaru.",
  PROFILE_INCOMPLETE: "Lengkapi atau perbarui dulu profilmu sebelum meminta rekomendasi.",
  CONFIRMATION_REQUIRED: "Ada yang perlu kamu periksa dan konfirmasi dulu sebelum ini disimpan.",
  IDEMPOTENCY_IN_PROGRESS: "Permintaan yang sama masih diproses. Coba lagi sebentar.",
  IDEMPOTENCY_CONFLICT: "Perubahan ini sudah pernah dikirim dengan isi berbeda. Tutup form lalu buka lagi.",
  JOURNAL_UNAVAILABLE: "Jurnal belum bisa dibuka di server ini.",
  ASSISTANT_UNAVAILABLE: "Assistant belum bisa dipakai di server ini.",
  SERVICE_UNAVAILABLE: SERVER_DOWN,
  INTERNAL_SERVER_ERROR: SERVER_DOWN,
  UNKNOWN: UNEXPECTED,
};

function waitTime(seconds: number) {
  return seconds < 60 ? `${Math.max(1, Math.ceil(seconds))} detik` : `${Math.ceil(seconds / 60)} menit`;
}

/** Someone changed the data after this page loaded it. */
export const isOutdated = (error: unknown) => error instanceof IunoApiError && error.code === "PRECONDITION_FAILED";

/** The fields that the API rejected, for the forms that show an error next to its field. */
export function fieldErrorsOf<Name extends string>(error: unknown, names: readonly Name[]): { name: Name; message: string }[] {
  const issues = error instanceof IunoApiError ? error.problem?.errors ?? [] : [];
  return issues.flatMap(({ path: [part, field], code, message }) => {
    const name = part === "body" ? names.find((candidate) => candidate === field) : undefined;
    // Our own rules explain themselves in Indonesian; the built-in checks of the schema do not.
    return name === undefined ? [] : [{ name, message: code === "custom" ? message : "Isian ini belum sesuai. Periksa lagi." }];
  });
}

/** What went wrong and what to do about it, in Indonesian. */
export function describeApiError(error: unknown): string {
  if (!(error instanceof IunoApiError)) return UNEXPECTED;
  if (error.code === "RATE_LIMIT_EXCEEDED") return `${MESSAGES[error.code]} Coba lagi ${error.retryAfter === undefined ? "beberapa saat lagi" : `dalam ${waitTime(error.retryAfter)}`}.`;
  // The API writes these for the user, and only it knows which rule was broken or what is missing.
  if (error.code === "PORTFOLIO_CONFLICT" || error.code === "JOB_CONFLICT" || error.code === "JOURNAL_UNAVAILABLE" || error.code === "ASSISTANT_UNAVAILABLE") return error.problem?.detail ?? MESSAGES[error.code];
  return MESSAGES[error.code];
}

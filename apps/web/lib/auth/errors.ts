import { IunoApiError, type ApiErrorCode } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { AuthError } from "./client";

const CLOSED = "Pendaftaran ditutup. Hanya email pemilik Iuno yang bisa membuat akun, dan hanya sekali.";
const CODE = "Kodenya salah atau sudah kedaluwarsa. Coba kode terbaru.";
const TWO_FACTOR_EXPIRED = "Waktu untuk memasukkan kode sudah habis. Masuk lagi dari awal.";

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Email atau password salah.",
  INVALID_EMAIL: "Alamat email belum benar.",
  PASSWORD_TOO_SHORT: "Password minimal 12 karakter.",
  PASSWORD_TOO_LONG: "Password terlalu panjang. Pakai paling banyak 128 karakter.",
  REGISTRATION_CLOSED: CLOSED,
  ACCOUNT_NOT_ALLOWED: "Akun ini tidak lagi diizinkan membuka Iuno.",
  ACCOUNT_NOT_LINKED: "Akun Google ini belum ditautkan. Masuk dengan cara lain dulu.",
  INVALID_CODE: CODE,
  INVALID_BACKUP_CODE: "Kode cadangan salah atau sudah pernah dipakai.",
  INVALID_TWO_FACTOR_COOKIE: TWO_FACTOR_EXPIRED,
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: TWO_FACTOR_EXPIRED,
  AUTH_CANCELLED: "Masuk dengan passkey dibatalkan.",
  ERROR_CEREMONY_ABORTED: "Masuk dengan passkey dibatalkan.",
  PASSKEY_NOT_FOUND: "Passkey ini tidak terdaftar. Masuk dengan password.",
  AUTHENTICATION_FAILED: "Passkey tidak bisa diverifikasi. Coba lagi atau masuk dengan password.",
};

const SHARED: readonly string[] = ["NETWORK", "RATE_LIMIT_EXCEEDED", "SERVICE_UNAVAILABLE", "INTERNAL_SERVER_ERROR", "CORS_ORIGIN_DENIED"] satisfies ApiErrorCode[];

/** Why signing in failed and what to do about it, in Indonesian. */
export function describeAuthError(error: unknown): string {
  if (!(error instanceof AuthError)) return describeApiError(error);
  const code = (SHARED.includes(error.code) ? error.code : "UNKNOWN") as ApiErrorCode;
  return MESSAGES[error.code] ?? describeApiError(new IunoApiError(code, error.status, error.retryAfter === undefined ? {} : { retryAfter: error.retryAfter }));
}

/** For the `?error=` that a failed Google sign-in comes back with. */
export const describeReturnedError = (code: string) =>
  MESSAGES[code.toUpperCase()] ?? "Masuk dengan Google tidak berhasil. Coba lagi atau pakai cara lain.";

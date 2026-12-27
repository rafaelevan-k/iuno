import { IunoApiError, type ApiErrorCode } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { AuthError } from "./account";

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
  INVALID_PASSWORD: "Passwordnya salah.",
  CREDENTIAL_ACCOUNT_NOT_FOUND: "Akun ini belum punya password.",
  TOTP_ALREADY_ENABLED: "Verifikasi dua langkah sudah menyala. Muat ulang halaman ini.",
  SESSION_NOT_FRESH: "Demi keamanan, masuk lagi dulu untuk melanjutkan tindakan ini.",
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: "Perangkat ini sudah punya passkey untuk Iuno.",
  AUTH_CANCELLED: "Masuk dengan passkey dibatalkan.",
  ERROR_CEREMONY_ABORTED: "Masuk dengan passkey dibatalkan.",
  PASSKEY_NOT_FOUND: "Passkey ini tidak terdaftar. Masuk dengan password.",
  AUTHENTICATION_FAILED: "Passkey tidak bisa diverifikasi. Coba lagi atau masuk dengan password.",
};

const SHARED: readonly string[] = ["NETWORK", "RATE_LIMIT_EXCEEDED", "SERVICE_UNAVAILABLE", "INTERNAL_SERVER_ERROR", "CORS_ORIGIN_DENIED"] satisfies ApiErrorCode[];

/** What the rest of the app knows too: the query client tries it again, or leaves for the login page. */
export function toApiError(error: unknown): unknown {
  if (!(error instanceof AuthError)) return error;
  const { code, status, retryAfter } = error;
  if (code === "UNAUTHORIZED") return new IunoApiError("AUTHENTICATION_REQUIRED", status);
  return SHARED.includes(code) ? new IunoApiError(code as ApiErrorCode, status, retryAfter === undefined ? {} : { retryAfter }) : error;
}

/** Why it failed and what to do about it, in Indonesian. */
export function describeAuthError(error: unknown): string {
  const known = toApiError(error);
  return known instanceof AuthError ? MESSAGES[known.code] ?? describeApiError(new IunoApiError("UNKNOWN", known.status)) : describeApiError(known);
}

/** The API only does this shortly after signing in. */
export const needsSignIn = (error: unknown) => error instanceof AuthError ? error.code === "SESSION_NOT_FRESH" : error instanceof IunoApiError && error.code === "REAUTHENTICATION_REQUIRED";

/** For the `?error=` that a failed Google sign-in comes back with. */
export const describeReturnedError = (code: string) =>
  MESSAGES[code.toUpperCase()] ?? "Masuk dengan Google tidak berhasil. Coba lagi atau pakai cara lain.";

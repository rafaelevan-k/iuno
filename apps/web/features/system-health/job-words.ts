import { PRIVACY_PAGE } from "@/lib/settings-address";

type JobWords = {
  name: string;
  /** What it means that this did not happen, in a sentence. */
  impact: string;
  /** Where the user starts it again. */
  startedAt?: { href: string; label: string };
};

const JOBS: Partial<Record<string, JobWords>> = {
  refresh_prices: { name: "Pembaruan harga otomatis", impact: "Harga belum diperbarui. Yang terakhir tetap dipakai dengan tanggalnya." },
  check_alerts: { name: "Pemeriksaan pantauan", impact: "Pengingat target harga dan harga usang bisa terlambat." },
  calculate_metrics: { name: "Perhitungan kinerja instrumen", impact: "Angka kinerja dan risiko instrumen belum memakai harga terbaru." },
  record_portfolio_values: { name: "Pencatatan nilai harian", impact: "Grafik nilai portofolio belum lengkap sampai hari terakhir." },
  detect_behavior: { name: "Pencarian pola keputusan", impact: "Pola terbaru dari keputusanmu belum terlihat di Jurnal & perilaku." },
  announce_reviews: { name: "Pengingat tinjauan", impact: "Ada keputusan yang mungkin sudah saatnya ditinjau tanpa kamu diberi tahu." },
  push_notification: { name: "Notifikasi ke perangkat", impact: "Satu notifikasi tidak sampai ke perangkatmu. Isinya tetap ada di aplikasi." },
  delete_expired_records: { name: "Pembersihan data lama", impact: "Data yang masa simpannya sudah lewat belum dihapus." },
  delete_due_accounts: { name: "Penghapusan akun", impact: "Akun yang jadwal hapusnya sudah lewat belum terhapus." },
  create_recommendation: { name: "Rekomendasi", impact: "Rekomendasi yang diminta tidak jadi dibuat.", startedAt: { href: "/recommendations", label: "Buka Rekomendasi" } },
  answer_question: { name: "Jawaban Assistant", impact: "Satu pertanyaan tidak terjawab.", startedAt: { href: "/assistant", label: "Buka Assistant" } },
  create_data_export: { name: "Ekspor data", impact: "File ekspornya tidak jadi dibuat.", startedAt: { href: PRIVACY_PAGE, label: "Buka Privasi dan data" } },
};

/** A newer API can have work that this version of the page has no words for. */
export const wordsForJob = (type: string): JobWords => JOBS[type] ?? { name: `Pekerjaan ${type}`, impact: "Dampaknya belum dijelaskan di versi halaman ini." };

/** What came of a request to a model. Each of them finishes "karena …". */
const AI_OUTCOMES: Partial<Record<string, string>> = {
  timeout: "penyedianya terlalu lama menjawab",
  rate_limited: "terlalu banyak permintaan sekaligus",
  quota_exhausted: "saldo atau kuota akun penyedianya habis",
  not_authorized: "API key-nya ditolak penyedia",
  unavailable: "penyedianya tidak bisa dihubungi",
  invalid_request: "penyedia menolak bentuk permintaannya",
  refused: "modelnya menolak menjawab",
  truncated: "jawabannya terpotong",
  invalid_output: "jawabannya tidak berbentuk seperti yang diminta",
  rejected: "jawabannya tidak lolos pemeriksaan Iuno",
};
export const reasonForAiFailure = (code: string) => AI_OUTCOMES[code] ?? `kendala ${code}`;

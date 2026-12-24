/*
 * What Iuno can find when it decides, with what it means to a model. An answer
 * can only be about one of these, so it cannot bring up something that Iuno did
 * not look at. The codes are the ones that a stored recommendation uses.
 */

export const REASONS = {
  purchase: "Pembelian yang dihitung Iuno, beserta porsi kelas asetnya sekarang, targetnya, dan alasan nominalnya tidak lebih besar.",
  score: "Skor instrumen menurut Iuno. Skor hanya bisa dibandingkan dengan instrumen sejenis dan bukan perkiraan hasil.",
  saving: "Uangnya belum cukup, jadi perlu menabung dulu.",
  available_cash: "Dari nominal yang diajukan, inilah yang bisa diinvestasikan.",
  remaining_cash: "Uang yang tersisa setelah pembelian dan tetap disimpan.",
  emergency_fund_below_floor: "Dana darurat di bawah batas paling sedikit, jadi tidak ada yang sebaiknya dibeli.",
  emergency_fund_below_target: "Dana darurat belum mencapai target. Sampai penuh, uang baru hanya ke reksa dana pasar uang.",
  emergency_fund_complete: "Dana darurat sudah mencapai target.",
  target_reached: "Porsi portofolio sudah mendekati target, jadi pembelian baru tidak membuatnya lebih sesuai.",
  no_target: "Target alokasi tidak punya tempat untuk yang bisa dibeli.",
  nothing_suits: "Tidak ada kandidat yang lolos semua batas pengguna.",
  watch_unknown: "Instrumennya cocok dengan target, tetapi datanya terlalu sedikit untuk membeli sekarang.",
  watch_expensive: "Instrumennya cocok dengan target, tetapi menabung untuk membelinya butuh terlalu lama.",
  asset_class_over_limit: "Porsi satu kelas aset yang dimiliki melewati batas pengguna.",
  issuer_over_limit: "Porsi satu penerbit yang dimiliki melewati batas pengguna.",
  risk_above_limit: "Tingkat risiko satu kepemilikan di atas batas pengguna.",
  repaid: "Pokok satu kepemilikan sudah dibayar kembali, tetapi pencairannya belum dicatat.",
  unjudged: "Ada instrumen yang belum bisa dinilai karena datanya kurang.",
  no_candidates: "Katalog belum punya instrumen dari kelas aset yang ada di target.",
} as const;

export const RISKS = {
  inflation: "Nilai uang yang disimpan bisa tergerus inflasi.",
  cash: "Nilai uang yang disimpan bisa tergerus inflasi.",
  money_market_fund: "Jarang turun, tetapi nilainya tidak dijamin dan hasilnya bisa di bawah inflasi.",
  bond_fund: "Bisa turun saat suku bunga naik atau saat penerbit obligasinya gagal bayar.",
  equity_fund: "Bisa turun tajam dan butuh waktu bertahun-tahun untuk pulih.",
  equity: "Saham satu perusahaan bisa kehilangan sebagian besar nilainya, dan dividennya tidak pasti.",
  corporate_bond: "Penerbitnya bisa gagal membayar kupon atau pokok.",
  retail_government_bond: "Dijamin negara, tetapi harganya bisa turun kalau dijual sebelum jatuh tempo.",
  tradable_government_bond: "Harganya turun saat suku bunga naik.",
  drawdown: "Penurunan terdalam dari puncaknya di masa lalu. Kalau ada faktanya, bandingkan dengan rugi terbesar yang masih bisa diterima pengguna.",
  illiquid: "Uangnya tidak bisa dicairkan kapan saja.",
  offering_window: "Iuno tidak tahu apakah instrumen ini sedang ditawarkan, jadi pengguna perlu memeriksa masa penawarannya.",
} as const;

export const ASSUMPTIONS = {
  needed_by: "Kapan uangnya dianggap dibutuhkan, dan dari mana tanggal itu.",
  target_allocation: "Target alokasi yang dipakai.",
  prices_from: "Tanggal harga yang dipakai.",
  default_limits: "Batas porsi memakai nilai bawaan Iuno karena pengguna belum mengaturnya.",
  saving_pace: "Perkiraan waktu menabung menganggap harga, minimum pembelian, dan tambahan bulanan tidak berubah.",
  no_forecast: "Iuno tidak memperkirakan hasil investasi, dan kinerja masa lalu tidak menjamin hasil berikutnya.",
} as const;

export const TRIGGERS = {
  price_above_buffer: "Harganya naik lebih dari cadangan harga pada alokasinya.",
  price_or_minimum_changed: "Harga atau minimum pembelian instrumen yang sedang ditabung berubah.",
  data_completed: "Data atau harga yang sekarang kurang sudah dilengkapi.",
  prices_outdated: "Harga yang dipakai sudah terlalu lama.",
  profile_changed: "Kondisi keuangan, tujuan, profil risiko, batas, atau portofolio berubah.",
  review_due: "Tanggal tinjau ulang sudah tiba.",
} as const;

export const CONFIDENCE_REASONS = {
  complete: "Semua data yang dibutuhkan tersedia dan masih berlaku.",
  score_incomplete: "Sebagian data untuk menilai instrumennya tidak ada.",
  price_flagged: "Ada harga yang berubah tidak biasa dan perlu dicocokkan dengan sumber lain.",
  candidates_unjudged: "Ada kandidat yang belum bisa dinilai, jadi mungkin ada pilihan yang lebih cocok.",
  holdings_without_price: "Sebagian kepemilikan tidak punya harga terbaru, jadi porsinya perkiraan.",
  cash_incomplete: "Catatan setoran belum lengkap, jadi porsi portofolio bisa meleset.",
  baseline_old: "Kondisi keuangan terakhir diperbarui lebih dari 12 bulan lalu.",
} as const;

type Codes<Meanings> = [keyof Meanings & string, ...(keyof Meanings & string)[]];
export const codesOf = <Meanings extends Record<string, string>>(meanings: Meanings) => Object.keys(meanings) as Codes<Meanings>;

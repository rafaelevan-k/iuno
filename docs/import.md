# Impor transaksi dari CSV

Aturannya ada di `packages/domain/src/imports`. Pratinjau dan penyimpanan memakai fungsi yang sama (`planImport`), jadi hasil keduanya tidak bisa berbeda aturan.

## Batas file

- CSV, paling besar 2 MB dan 5.000 baris. Lembar kerja Excel dan PDF ditolak.
- Pemisah kolom titik koma, koma, atau tab dikenali dari judulnya. Baris `sep=;` dari Excel dilewati.
- Template kosong tersedia di `GET /v1/imports/transactions/template`.

## Cara membaca isian

- **Tanggal** memakai format yang dipilih pengguna dan tidak pernah ditebak, karena 03/04/2026 bisa berarti dua tanggal. Tahun harus empat angka. Tanpa jam, transaksi dianggap terjadi pukul 00.00 WIB.
- **Angka** boleh campur antara `1.234,56` dan `1,234.56`. Format yang dipilih hanya menentukan angka yang bisa dibaca dua cara, seperti `1.234`. Angka negatif ditolak: arah uang mengikuti jenis transaksi.
- **Teks yang diawali tanda petik lalu tanda rumus**, seperti `'=A1`, dibaca tanpa petiknya. Begitulah [ekspor](export.md#rumus-di-dalam-csv) menulisnya.
- **Jenis**: Beli, Jual, Dividen, Kupon, Biaya, Pajak, Setoran, Penarikan, atau kode API seperti `cash_deposit`. Beli dan Jual pada reksa dana dicatat sebagai subscription dan redemption.
- **Nominal** ditulis sebelum biaya dan pajak. Kalau hanya dua dari unit, harga, dan nominal yang terisi, yang ketiga dihitung dan ditandai. Kalau ketiganya terisi tetapi tidak cocok, barisnya ditolak. Nominal nol hanya diterima kalau harga per unitnya juga ditulis nol, misalnya unit gratis.
- **Biaya dan pajak** pada setoran, penarikan, atau baris biaya tersendiri ditolak, karena tidak akan mengurangi kas.

## Instrumen

Dicocokkan dengan kode, lalu nama, tanpa membedakan huruf besar atau tanda baca. Instrumen yang sudah jatuh tempo atau delisting juga dikenali. Instrumen yang belum ada butuh kelas aset, dan baru dibuat saat impor disimpan.

## Dugaan duplikat

Sebuah baris diduga duplikat kalau jenis, instrumen, unit, dan nominalnya sama dengan:

- transaksi aktif di ledger pada tanggal yang sama (WIB), atau
- baris lain di file dengan waktu yang sama.

Nomor referensi yang berbeda membuktikan bahwa keduanya bukan duplikat. Duplikat tidak ikut disimpan kecuali pengguna memilihnya.

## Urutan unit

Baris digabung dengan ledger dan diperiksa menurut waktu. Penjualan ditolak kalau unitnya belum dimiliki pada saat itu, atau masih dibutuhkan oleh penjualan yang sudah tercatat sesudahnya.

## Penyimpanan

Pratinjau tidak menulis apa pun ke `transactions` atau `instruments`. Isinya disimpan di `import_batches` dan `import_rows`, lalu dihapus otomatis setelah 24 jam. Isi asli file tidak disimpan.

Saat disimpan, baris yang dipilih diperiksa lagi terhadap ledger terkini. Kalau ada satu saja yang tidak lagi cocok, tidak ada yang disimpan dan barisnya disebutkan. Setelah berhasil, salinan barisnya dihapus karena ledger sudah memilikinya.

## Pembatalan

Membatalkan impor menandai semua transaksinya sebagai batal; tidak ada yang dihapus. Pembatalan ditolak, dengan daftar transaksinya, kalau:

- transaksi dari impor itu sudah dikoreksi, atau
- penjualan yang dicatat di luar impor memakai unit dari impor itu.

Transaksi impor yang sudah dibatalkan satu per satu tidak menghalangi. Instrumen baru tetap ada di katalog.

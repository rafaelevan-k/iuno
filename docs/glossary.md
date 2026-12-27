# Daftar istilah

Penjelasan istilah investasi, untuk belajar. Isinya di `packages/domain/src/glossary`, dan ditampilkan di tiga tempat:

- **Halaman Belajar istilah** (`/learn`): semua istilah, dengan pencarian.
- **Istilah di halaman lain**: kata bergaris titik-titik yang membuka penjelasannya. Ada di Portofolio, Bandingkan, Rekomendasi, dan Tujuan.
- **[Assistant](assistant.md)**: menjelaskan istilah hanya dari daftar ini. Yang dikirim ke model hanya nama dan artinya, tanpa contoh.

Penjelasannya ditulis untuk Iuno dan **belum ditinjau ahli keuangan**.

## Isi satu istilah

| Bagian | Isi |
|---|---|
| `term`, `aliases` | Nama seperti di halaman, dan nama lainnya. Satu nama hanya untuk satu istilah |
| `category` | Kelompoknya di halaman Belajar istilah |
| `meaning` | Artinya, paling banyak 260 karakter |
| `example` | Contoh dengan jumlah Rupiah karangan |
| `misunderstanding` | Yang sering keliru |

- **Tidak menyarankan apa pun.** Tidak ada nama produk, ajakan membeli atau menjual, atau janji hasil.
- **Contoh harus cocok dengan rumusnya.** Test menghitung ulang contohnya dengan kode yang sama seperti di halaman: [metrik](formulas.md), [kinerja](performance.md), [portofolio](portfolio.md), [tujuan](goals.md), dan [dana yang bisa diinvestasikan](eligibility.md). Kalau aturannya berubah, test itu gagal sampai penjelasannya ikut diubah.
- **ID tidak berubah**, karena menjadi alamat: `/learn#duration`.

## Menambah istilah

1. Tambahkan di `packages/domain/src/glossary/index.ts`, di kelompoknya. Kalau contohnya hasil hitungan Iuno, tambahkan juga ke test.
2. Pasang di halaman dengan `<Term id="…">` atau `explains="…"` pada `Figure`. ID yang tidak ada ditolak TypeScript dan test.
3. Jangan pasang di dalam tautan, tombol, atau label isian, karena istilah itu sendiri sebuah tombol.

## Tanpa koneksi

`/learn` adalah halaman statis yang seluruh isinya sudah ada di HTML, jadi ikut disimpan [service worker](offline.md) bersama aplikasi. Penjelasan di halaman lain dimuat saat istilah pertama kali dibuka, dari berkas aplikasi yang juga sudah tersimpan.

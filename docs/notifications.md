# Notifikasi ke perangkat (Web Push)

Setiap notifikasi selalu tercatat di aplikasi (`GET /v1/notifications`). Dokumen ini menjelaskan bagaimana sebagian darinya juga sampai ke perangkat, tanpa membocorkan data finansial.

## Yang dikirim

Pesan ke perangkat hanya punya dua isi, sesuai `PushMessageSchema`:

| Isi | Contoh |
|---|---|
| `category` | `price_target`, `stale_price`, `review_due`, atau `decision_review_due` |
| `notificationId` | ID acak notifikasinya |

Tidak ada tempat untuk nominal, nama produk, atau isi rekomendasi. Kalimat yang tampil di layar kunci sudah tersimpan di aplikasi (`PUSH_TEXTS` di `packages/domain/src/notifications`) dan tidak punya bagian yang diisi belakangan. Test memeriksa setiap kalimat terhadap daftar data terlarang, dan memeriksa isi pesan yang sungguh dikirim setelah dibuka enkripsinya.

Pesan dienkripsi untuk browser penerimanya. Layanan notifikasi browser (Google, Mozilla, Apple, Microsoft) tidak bisa membacanya, tetapi tahu kapan pesan dikirim dan server mana pengirimnya. `VAPID_SUBJECT` juga terlihat oleh mereka.

## Pilihan pengguna

`/v1/notification-settings` menyimpan jenis mana yang dikirim dan jam tenangnya.

- **Semua jenis mati** sampai kamu menyalakannya, termasuk jenis yang baru ditambahkan nanti.
- **Jam tenang** bawaannya 22.00–07.00 WIB dan bisa melewati tengah malam. Notifikasi yang muncul di jam itu dikirim setelah jamnya berakhir. `null` berarti tidak ada jam tenang.

## Perangkat

`POST /v1/push-subscriptions` mendaftarkan satu browser. `GET` memberi kunci publik server untuk mendaftar, dan daftar browser yang sudah ada.

- Hanya alamat layanan notifikasi yang dikenal yang diterima. Tanpa batas itu, siapa pun yang masuk bisa menyuruh server mengirim permintaan ke jaringannya sendiri.
- Browser yang sama tidak tercatat dua kali. Kalau akun lain masuk di browser itu dan mendaftar, browser itu menjadi miliknya.
- Kunci enkripsi browser tidak pernah ditampilkan lagi.

Semuanya diatur di **Pengaturan > Notifikasi** (`/settings/notifications`). Browser baru meminta izin setelah tombol "Aktifkan di sini" ditekan.

| Keadaan perangkat | Yang tampil |
|---|---|
| Belum ditanya, atau pertanyaannya ditutup | Tombol untuk mengaktifkan |
| Izin ditolak | Cara membukanya lagi. Halaman menyadarinya begitu kamu kembali dari setelan browser |
| iPhone atau iPad tanpa Iuno di Layar Utama | Cara memasangnya. Safari baru menawarkan notifikasi setelah itu |
| Browser tidak mendukung | Browser atau versi iOS yang bisa |
| Server tanpa kunci | Perintah untuk membuatnya |
| Terdaftar dengan kunci server yang lama | Dianggap belum aktif, lalu didaftarkan ulang saat tombolnya ditekan |

**Keluar dari akun** juga menghentikan notifikasi di browser itu. Server baru tahu pada kiriman berikutnya, karena layanan notifikasi menjawab 410. Sesi yang habis dengan sendirinya tidak menghentikannya.

## Saat pesan sampai

Service worker (`apps/web/service-worker/push.ts`) menampilkan kalimat dari `PUSH_TEXTS`. Pesan yang tidak dikenali tampil sebagai "Ada pemberitahuan baru"; isinya tidak pernah ikut tampil.

- Kiriman ulang dari notifikasi yang sama tidak berbunyi dua kali.
- Beberapa notifikasi sejenis digabung menjadi satu, dan kliknya membuka daftarnya.
- Klik membuka `/notifications/<id>` di jendela baru, supaya isian yang belum disimpan di jendela lain tidak hilang. Halaman itu menandainya sudah dibaca, lalu pindah ke sumbernya. Kalau sesinya sudah habis, kamu masuk dulu dan kembali ke tujuan yang sama.

## Pengiriman

Job `push_notification` disimpan bersama notifikasinya dalam satu transaksi, jadi yang satu tidak pernah ada tanpa yang lain. Job itu dijalankan oleh `tick`, jadi notifikasi sampai kira-kira 2 sampai 3 menit kemudian.

Saat berjalan, job melihat keadaan terakhir: notifikasi yang sudah dibaca, atau jenisnya sudah dimatikan, tidak dikirim.

| Jawaban layanan notifikasi | Yang terjadi |
|---|---|
| Diterima | Waktunya dicatat |
| 404 atau 410 | Browser dihapus dari daftar |
| 429, 5xx, atau tidak ada jawaban | Dicoba lagi, hanya untuk browser itu |
| Penolakan lain | Tidak dicoba lagi; tercatat sebagai `dead` dengan kode `PUSH_REFUSED` |

Pesan yang belum sampai disimpan layanan notifikasi paling lama 24 jam. Setelah itu notifikasinya tetap ada di aplikasi.

## Kunci server

```sh
pnpm push:create-key
```

Perintah ini membuat `VAPID_PRIVATE_KEY` dan menyimpannya di `.env` tanpa menampilkannya. Kunci publiknya dihitung dari kunci itu. Kunci yang sudah ada tidak pernah ditimpa. Di hosting, simpan nilainya sebagai rahasia.

- Tanpa kunci, notifikasi di aplikasi tetap jalan, tetapi tidak ada yang dikirim ke perangkat.
- **Mengganti kunci** membuat semua pendaftaran lama ditolak. Setiap perangkat harus mengaktifkan notifikasi lagi.
- `VAPID_SUBJECT` adalah alamat yang bisa dihubungi layanan notifikasi kalau ada masalah. Bawaannya `BETTER_AUTH_URL` kalau memakai HTTPS.

## Yang belum dicoba

- Pengiriman ke layanan notifikasi sungguhan. Test memakai jawaban tiruan, karena pendaftaran browser hanya bisa dibuat di browser yang terhubung ke layanannya. Service worker-nya sudah dicoba di Chromium dengan pesan yang dimasukkan lewat alat pengembang.
- iPhone, iPad, dan Android sungguhan.

Browser kadang mengganti alamat pendaftarannya sendiri. Iuno tidak mendaftarkannya ulang di belakang layar; halaman pengaturan menampilkannya sebagai belum aktif.

# Preferensi dan nilai bawaannya

Dokumen ini menjelaskan arti setiap preferensi di `/v1/settings` dan nilai yang berlaku sebelum kamu mengubahnya. Sumbernya ada di `packages/domain/src/profile/settings.ts`, dan test memastikan tabel di bawah sama dengan kodenya. Nilainya adalah keputusan produk Iuno, bukan standar regulator, dan belum ditinjau ahli keuangan.

## Di mana mengubahnya

| Halaman | Isinya |
|---|---|
| `/settings/finances` | Kondisi keuangan: versi yang berlaku, versi baru, dan riwayat dengan perbandingannya |
| `/settings/risk-profile` | Kuesioner profil risiko dan riwayat hasilnya |
| `/settings/limits` | Batas porsi, cadangan kas, dan daftar larangan |
| `/settings/ai` | Saklar AI, model, budget, dan pemakaian per penyedia. API key hanya bisa diisi di server. |
| `/settings/data-sources` | Keadaan sumber harga, harga yang perlu dilihat, dan indikator ekonomi |
| `/settings/security` | Passkey, password, verifikasi dua langkah, dan perangkat yang sedang masuk |
| `/settings/notifications` | [Notifikasi](notifications.md) dan jam tenang |
| `/settings/privacy` | Persetujuan, masa simpan, [ekspor](export.md), dan [hapus akun](account-deletion.md) |
| `/behavior?tab=patterns` | [Sinyal perilaku](behavior.md) |

Setiap bagian disimpan sendiri. Kalau bagian yang sama ternyata sudah diubah dari tempat lain, isianmu tidak disimpan dulu: halaman memberi tahu, dan baru menggantinya kalau kamu menyimpan sekali lagi. Pindah halaman dengan isian yang belum disimpan selalu ditanya dulu.

Daftar perangkat dan pendaftaran passkey hanya terbuka dalam 24 jam setelah masuk. Lewat dari itu, halamannya meminta kamu masuk lagi.

## Batas porsi per kelas aset

Porsi terbesar dari seluruh portofolio yang boleh dicapai lewat pembelian baru. Batas ini tidak menyuruhmu menjual saat harga naik. Kas tidak dibatasi, karena uang yang belum diinvestasikan harus selalu boleh disimpan.

| Kelas aset | Batas bawaan |
|---|---|
| `money_market_fund` | 100% |
| `government_bond` | 80% |
| `bond_fund` | 80% |
| `equity_fund` | 60% |
| `equity` | 30% |
| `corporate_bond` | 20% |

Batas risiko dari profil risiko tetap berlaku. Yang dipakai selalu yang lebih ketat.

## Batas porsi per penerbit

Bawaan: 10%. Batas ini ditujukan untuk saham dan obligasi korporasi, karena satu perusahaan bisa gagal. Untuk reksa dana dan surat berharga negara yang dipakai hanya batas kelas aset: aset reksa dana disimpan di bank kustodian, terpisah dari harta manajer investasinya.

## Daftar larangan

Instrumen dan penerbit yang tidak boleh direkomendasikan. Bawaannya kosong. Nama penerbit dicocokkan tanpa membedakan huruf besar dan kecil.

## Cadangan kas

Bawaan: Rp0. Jumlah kas yang tidak boleh dipakai untuk membeli, di luar dana darurat. Dana darurat sudah punya pengamannya sendiri, jadi Iuno tidak mengarang cadangan tambahan.

## AI

Bawaan: menyala. Ini saklar utama: kalau dimatikan, tidak ada yang dikirim ke penyedia AI mana pun, apa pun persetujuan yang pernah kamu berikan. Menyalakannya saja belum mengirim apa pun; persetujuan per penyedia tetap diperlukan. [Assistant](assistant.md) tidak bisa menjawab selama saklar ini mati.

## Model AI

Bawaan: `aiModel` kosong, jadi model bawaan server yang dipakai. `aiBackupModel` juga kosong, jadi tidak ada data yang berpindah ke penyedia lain saat model utama terganggu. Hanya model yang lolos evaluasi dan yang penyedianya sudah kamu setujui yang bisa dipilih. Penjelasan lengkapnya ada di [ai-providers.md](ai-providers.md#pilihan-pengguna).

## Budget AI per bulan

Bawaan: Rp75.000 untuk gabungan semua penyedia, paling tinggi Rp1.000.000. Rp0 berarti AI tidak dipakai. Biaya terbesar satu permintaan dipesan dulu, jadi AI bisa berhenti sedikit sebelum budget habis. Cara menghitungnya ada di [ai.md](ai.md#budget).

## Masa simpan

| Data | Bawaan | Paling singkat |
|---|---|---|
| `assistantConversations` | 90 hari | 1 hari |
| `deletedJournals` | 30 hari | 1 hari |
| `aiUsageLogs` | 365 hari | 62 hari |
| `exports` | 7 hari | 1 hari |
| `syncPayloads` | 30 hari | 1 hari |

Masa simpan percakapan dihitung dari pertanyaan terakhirnya. `exports` berlaku untuk catatan bahwa ekspor pernah dibuat; [filenya](export.md) selalu dihapus setelah 24 jam. `syncPayloads` berlaku untuk isi [perubahan dari perangkat](sync.md#yang-disimpan) yang sudah selesai. Semuanya paling lama 3.650 hari. Data lain punya [masa simpan tetap](account-deletion.md#masa-simpan). Catatan pemakaian AI minimal 62 hari, karena budget bulanan dihitung dari catatan itu.

## Sinyal perilaku

Kelima sinyal aktif secara bawaan: `fomo`, `loss_aversion`, `recency_bias`, `risk_drift`, dan `budget_drift`. Deteksinya berjalan di server Iuno tanpa AI, dan tujuannya memberi jeda sebelum keputusan yang berisiko. Setiap sinyal bisa dimatikan sendiri-sendiri, dan langsung berhenti berpengaruh. Arti dan aturannya ada di [behavior.md](behavior.md).

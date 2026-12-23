# Profil risiko

Versi kuesioner: `2026-12`

Dokumen ini menjelaskan cara skor profil risiko dihitung. Sumbernya ada di `packages/domain/src/profile`, dan test memastikan isi tabel di bawah selalu sama dengan kodenya. Pertanyaan, bobot, dan ambang ini adalah keputusan produk Iuno, bukan standar regulator, dan belum ditinjau ahli keuangan.

## Cara menghitung

1. Setiap jawaban bernilai 0 sampai 100. Makin tinggi, makin besar ruang untuk risiko.
2. Skor tiap dimensi adalah rata-rata tertimbang jawabannya, dibulatkan ke bawah.
3. **Batas risiko adalah nilai terendah antara capacity dan willingness.** Kemauan yang tinggi tidak menutupi kemampuan yang rendah, dan sebaliknya.
4. Toleransi rugi, pengetahuan, dan jangka waktu ditampilkan terpisah. Ketiganya tidak menaikkan maupun menurunkan batas ini. Pengetahuan menentukan apakah saham dan obligasi satu perusahaan boleh direkomendasikan, dan jangka waktu dipakai kalau uangnya tidak untuk satu tujuan. Lihat [kelayakan kandidat](eligibility.md).
5. Server selalu menghitung ulang skor. Skor yang dikirim client diabaikan.

Setiap perubahan yang dapat memengaruhi skor wajib memakai versi kuesioner baru, karena hasil hanya dapat dibandingkan dalam versi yang sama.

## Pertanyaan, bobot, dan nilai jawaban

### Capacity — kemampuan finansial

Seberapa besar kerugian yang sanggup ditanggung keuanganmu.

| Pertanyaan | Bobot | Nilai jawaban |
|---|---|---|
| `income_stability` | 2 | Belum ada pemasukan rutin: **0**<br>Ada, tetapi jumlah dan waktunya sering berubah: **30**<br>Cukup stabil, sesekali berubah: **70**<br>Stabil setiap bulan: **100** |
| `emergency_cover` | 3 | Kurang dari 1 bulan: **0**<br>1 sampai 3 bulan: **30**<br>3 sampai 6 bulan: **70**<br>Lebih dari 6 bulan: **100** |
| `debt_burden` | 2 | Lebih dari 35%: **0**<br>15% sampai 35%: **35**<br>Kurang dari 15%: **75**<br>Tidak ada: **100** |
| `loss_impact` | 3 | Kebutuhan pokok terganggu: **0**<br>Rencana penting harus ditunda: **30**<br>Hanya keinginan kecil yang tertunda: **75**<br>Hampir tidak terasa: **100** |

### Willingness — kemauan

Seberapa besar naik turun yang kamu inginkan demi hasil lebih tinggi.

| Pertanyaan | Bobot | Nilai jawaban |
|---|---|---|
| `main_goal` | 1 | Nilainya tidak turun: **0**<br>Hasil kecil yang relatif stabil: **30**<br>Pertumbuhan, walau nilainya naik turun: **70**<br>Pertumbuhan setinggi mungkin, walau bisa rugi besar: **100** |
| `outcome_range` | 2 | Antara Rp1.000.000 dan Rp1.050.000: **0**<br>Antara Rp950.000 dan Rp1.100.000: **30**<br>Antara Rp850.000 dan Rp1.200.000: **65**<br>Antara Rp650.000 dan Rp1.400.000: **100** |
| `fluctuation_comfort` | 1 | Sangat tidak tenang: **0**<br>Kurang nyaman, tetapi bisa menahan diri: **35**<br>Biasa saja: **75**<br>Tidak terganggu sama sekali: **100** |

### Loss tolerance — toleransi rugi

Bagaimana kamu menghadapi kerugian yang benar-benar terjadi.

| Pertanyaan | Bobot | Nilai jawaban |
|---|---|---|
| `largest_loss` | 1 | Sekitar 2%: **0**<br>Sekitar 10%: **35**<br>Sekitar 20%: **70**<br>Sekitar 40%: **100** |
| `loss_reaction` | 1 | Menjual semuanya: **0**<br>Menjual sebagian: **35**<br>Menahan dan meninjau alasan awalnya: **80**<br>Tetap menambah sesuai rencana rutin: **100** |

### Knowledge — pengetahuan

Pengalaman dan pemahaman tentang produk.

| Pertanyaan | Bobot | Nilai jawaban |
|---|---|---|
| `experience` | 1 | Belum pernah berinvestasi: **0**<br>Deposito, emas, atau reksa dana pasar uang: **35**<br>Reksa dana obligasi atau obligasi negara: **65**<br>Saham atau reksa dana saham: **100** |
| `bond_prices` | 1 | Naik: **0**<br>Turun: **100**<br>Tidak berubah: **0**<br>Saya belum tahu: **0** |
| `diversification` | 1 | Saham satu perusahaan: **0**<br>Reksa dana berisi saham banyak perusahaan: **100**<br>Keduanya sama: **0**<br>Saya belum tahu: **0** |

### Horizon — jangka waktu

Kapan dananya dibutuhkan.

| Pertanyaan | Bobot | Nilai jawaban |
|---|---|---|
| `time_until_use` | 2 | Kurang dari 1 tahun: **0**<br>1 sampai 3 tahun: **30**<br>3 sampai 5 tahun: **65**<br>Lebih dari 5 tahun: **100** |
| `early_withdrawal` | 1 | Sangat mungkin: **0**<br>Mungkin: **35**<br>Kecil kemungkinannya: **75**<br>Hampir tidak mungkin: **100** |

## Batas risiko ke tingkat risiko instrumen

Instrumen punya tingkat risiko 1 (paling rendah) sampai 7 (paling tinggi). Batas risiko menentukan tingkat tertinggi yang boleh direkomendasikan. Tingkat itu disimpan bersama hasil penilaian, jadi perubahan tabel ini tidak mengubah hasil lama.

| Batas risiko | Tingkat instrumen tertinggi |
|---|---|
| 0–14 | 1 |
| 15–29 | 2 |
| 30–44 | 3 |
| 45–59 | 4 |
| 60–74 | 5 |
| 75–89 | 6 |
| 90–100 | 7 |

## Kapan perlu dinilai ulang

Hasil terbaru ditandai perlu dinilai ulang bila salah satu hal ini terjadi:

- **Usianya lebih dari 12 bulan** (`OLDER_THAN_12_MONTHS`).
- **Kondisi keuangan berubah besar** (`BASELINE_CHANGED`) dibanding saat penilaian: pemasukan atau pengeluaran berubah 25% atau lebih, utang berubah sebesar 25% pemasukan setahun atau lebih, atau dana darurat berkurang 25% atau lebih. Dana darurat yang bertambah tidak dihitung, karena menabung memang rencananya.

Bila kondisi keuangan baru diisi setelah penilaian, versi pertamanya menjadi pembanding.

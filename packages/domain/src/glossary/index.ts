export const TERM_CATEGORIES = {
  product: "Jenis investasi",
  price: "Harga, unit, dan biaya",
  bond: "Obligasi",
  result: "Hasil",
  risk: "Risiko",
  plan: "Rencana dan pembagian uang",
  market: "Perusahaan dan ekonomi",
} as const;
export type TermCategory = keyof typeof TERM_CATEGORIES;

type Explanation = Readonly<{
  /** As it is written on the pages. */
  term: string;
  /** Other names for the same thing. No name stands for two terms. */
  aliases: readonly string[];
  category: TermCategory;
  meaning: string;
  /** With amounts in rupiah that are made up, for no product in particular. */
  example: string;
  /** What people often get wrong about it. */
  misunderstanding: string;
}>;

/**
 * Every term that Iuno explains, in the only place where it is explained: the
 * pages, the glossary itself, and the assistant all read it from here. It
 * teaches, and never says what to buy. Formulas are those of docs/formulas.md,
 * docs/performance.md, and docs/portfolio.md; the test works out the examples
 * with the code behind them.
 *
 * The key is part of an address (/learn#duration), so it does not change.
 */
const EXPLANATIONS = {
  "mutual-fund": {
    term: "Reksa dana", aliases: ["reksadana"], category: "product",
    meaning: "Dana dari banyak orang yang dikelola manajer investasi. Kamu memiliki unitnya, dan nilainya mengikuti aset di dalamnya. Reksa dana bukan simpanan bank dan tidak dijamin LPS.",
    example: "Rp1.000.000 di reksa dana dengan NAB Rp2.000 menjadi 500 unit. Kalau NAB-nya turun ke Rp1.900, nilainya Rp950.000.",
    misunderstanding: "Izin OJK bukan jaminan untung. Izin mengatur cara dananya dikelola, sedangkan hasilnya tetap mengikuti pasar.",
  },
  "money-market-fund": {
    term: "Reksa dana pasar uang", aliases: ["RDPU"], category: "product",
    meaning: "Reksa dana yang berisi deposito dan surat utang yang jatuh tempo kurang dari satu tahun. Nilainya jarang turun, tetapi tidak dijamin.",
    example: "Rp5.000.000 dengan hasil 4% setahun menjadi Rp5.200.000. Angka 4% hanya contoh, dan hasil sebenarnya berubah-ubah.",
    misunderstanding: "Ini bukan deposito, walaupun sebagian isinya deposito. Nilainya bisa turun, dan uangmu tidak dijamin LPS.",
  },
  "bond-fund": {
    term: "Reksa dana obligasi", aliases: ["reksa dana pendapatan tetap", "RDPT"], category: "product",
    meaning: "Reksa dana yang sebagian besar berisi obligasi. Nilainya bisa turun saat suku bunga naik atau saat penerbit obligasi gagal bayar. Disebut juga reksa dana pendapatan tetap, walaupun hasilnya tidak tetap.",
    example: "Rp10.000.000 yang turun 3% karena suku bunga naik menjadi Rp9.700.000, walaupun tidak ada obligasi di dalamnya yang gagal bayar.",
    misunderstanding: "“Pendapatan tetap” adalah nama jenis asetnya, bukan janji bahwa hasilmu tetap.",
  },
  "equity-fund": {
    term: "Reksa dana saham", aliases: ["RDS"], category: "product",
    meaning: "Reksa dana yang sebagian besar berisi saham. Nilainya bisa turun tajam dan butuh waktu bertahun-tahun untuk pulih.",
    example: "Rp10.000.000 yang turun 40% menjadi Rp6.000.000. Untuk kembali ke Rp10.000.000, nilainya harus naik sekitar 67%.",
    misunderstanding: "Berisi banyak saham bukan berarti aman dari penurunan. Saat seluruh pasar jatuh, hampir semua isinya ikut turun.",
  },
  stock: {
    term: "Saham", aliases: [], category: "product",
    meaning: "Bukti kepemilikan atas sebagian perusahaan. Harganya mengikuti jual beli di bursa, dan pemegangnya bisa mendapat dividen.",
    example: "100 lembar seharga Rp5.000 bernilai Rp500.000. Kalau harganya turun ke Rp4.000, nilainya Rp400.000.",
    misunderstanding: "Harga per lembar yang kecil bukan berarti murah. Yang perlu dilihat adalah harganya dibanding laba dan aset perusahaannya.",
  },
  bond: {
    term: "Obligasi", aliases: ["surat utang", "bond"], category: "product",
    meaning: "Surat utang. Kamu meminjamkan uang ke penerbitnya, mendapat kupon secara berkala, dan mendapat pokoknya kembali saat jatuh tempo selama penerbitnya mampu membayar.",
    example: "Obligasi Rp1.000.000 dengan kupon 6% membayar Rp60.000 setahun sebelum pajak, lalu Rp1.000.000 saat jatuh tempo.",
    misunderstanding: "Obligasi tetap bisa merugi. Harganya turun saat suku bunga naik, dan penerbitnya bisa gagal bayar.",
  },
  "government-bond": {
    term: "SBN", aliases: ["surat berharga negara", "SBN ritel", "ORI", "sukuk ritel"], category: "product",
    meaning: "Surat berharga negara, yaitu surat utang yang diterbitkan pemerintah. SBN ritel dijual untuk perorangan. Pembayarannya dijamin negara, tetapi harganya bisa turun kalau dijual sebelum jatuh tempo.",
    example: "SBN ritel Rp1.000.000 dengan kupon 6% yang dibayar bulanan memberi Rp5.000 sebulan sebelum pajak.",
    misunderstanding: "Yang dijamin negara adalah kupon dan pokoknya, bukan harga jualnya sebelum jatuh tempo.",
  },
  deposit: {
    term: "Deposito", aliases: ["deposito berjangka", "time deposit"], category: "product",
    meaning: "Simpanan bank yang ditahan sampai jangka waktunya selesai, dengan bunga yang disepakati di awal. LPS menjamin simpanan bank dengan batas dan syarat tertentu.",
    example: "Rp10.000.000 dengan bunga 4% setahun menghasilkan Rp400.000 setahun sebelum pajak.",
    misunderstanding: "Bunga yang pasti belum tentu menambah daya beli. Kalau harga barang naik lebih cepat dari bunganya, uangmu bisa membeli lebih sedikit.",
  },
  "investment-manager": {
    term: "Manajer investasi", aliases: ["fund manager"], category: "product",
    meaning: "Perusahaan berizin OJK yang memutuskan isi reksa dana. Uang dan asetnya disimpan terpisah di bank kustodian, bukan oleh manajer investasinya.",
    example: "Biaya pengelolaan 2% dari Rp10.000.000 berarti sekitar Rp200.000 setahun, saat nilainya naik maupun turun.",
    misunderstanding: "Hasil bagus tahun lalu belum tentu terulang, juga kalau pengelolanya sama.",
  },

  "net-asset-value": {
    term: "NAB", aliases: ["NAV", "nilai aktiva bersih"], category: "price",
    meaning: "Nilai aktiva bersih per unit, yaitu harga satu unit reksa dana. Dihitung dari nilai seluruh aset reksa dana dikurangi kewajibannya, lalu dibagi jumlah unit. Umumnya terbit sekali setiap hari bursa.",
    example: "Aset Rp1.050.000.000 dengan kewajiban Rp50.000.000 dan 800.000 unit menghasilkan NAB Rp1.250 per unit.",
    misunderstanding: "NAB yang rendah bukan berarti murah. Kenaikan 5% sama besarnya untuk uangmu, baik NAB-nya Rp1.000 maupun Rp10.000.",
  },
  unit: {
    term: "Unit", aliases: ["unit penyertaan"], category: "price",
    meaning: "Satuan kepemilikanmu: lembar untuk saham, unit penyertaan untuk reksa dana. Nilainya adalah jumlah unit dikali harga per unit.",
    example: "Rp500.000 di NAB Rp1.250 menjadi 400 unit. Saat NAB-nya Rp1.300, nilainya Rp520.000.",
    misunderstanding: "Jumlah unit tidak bertambah karena harganya naik. Yang berubah adalah nilai setiap unitnya.",
  },
  lot: {
    term: "Lot", aliases: [], category: "price",
    meaning: "Satuan pembelian saham di bursa. Di Bursa Efek Indonesia, satu lot berisi 100 lembar.",
    example: "Saham seharga Rp2.500 per lembar butuh Rp250.000 untuk satu lot, belum termasuk biaya.",
    misunderstanding: "Isi satu lot tidak sama untuk semua produk. Obligasi dan reksa dana punya kelipatan pembeliannya sendiri.",
  },
  "trading-cost": {
    term: "Biaya beli dan jual", aliases: ["biaya transaksi", "biaya pembelian", "biaya penjualan"], category: "price",
    meaning: "Biaya setiap kali membeli atau menjual. Bisa berupa persentase, jumlah tetap, atau dengan batas minimum. Saat membandingkan, Iuno menjumlahkan persentase beli dan jualnya.",
    example: "Biaya beli 0,15% dan jual 0,25% digabung menjadi 0,4%. Untuk Rp1.000.000, itu sekitar Rp4.000 sekali beli lalu jual.",
    misunderstanding: "Biaya kecil tetap terasa kalau sering dibayar. Makin sering membeli dan menjual, makin banyak hasil yang terpotong.",
  },
  "management-fee": {
    term: "Biaya pengelolaan", aliases: ["expense ratio", "management fee"], category: "price",
    meaning: "Biaya tahunan untuk mengelola reksa dana. Biaya ini sudah dipotong di dalam NAB, jadi tidak ditagih terpisah.",
    example: "Biaya 2% setahun untuk Rp10.000.000 kira-kira Rp200.000. NAB yang kamu lihat sudah dikurangi biaya itu.",
    misunderstanding: "Jangan menguranginya lagi dari return. Return reksa dana dihitung dari NAB, jadi biayanya sudah terhitung.",
  },
  settlement: {
    term: "Penyelesaian transaksi", aliases: ["settlement"], category: "price",
    meaning: "Jarak antara hari transaksi dan hari uang atau asetnya benar-benar berpindah, biasanya dihitung dalam hari bursa.",
    example: "Rp2.000.000 hasil jual hari Senin dengan penyelesaian dua hari bursa baru diterima hari Rabu, kalau tidak ada libur bursa.",
    misunderstanding: "Sudah terjual bukan berarti uangnya sudah bisa dipakai. Beri jarak sebelum tanggal pembayaran yang penting.",
  },
  "stale-price": {
    term: "Harga kedaluwarsa", aliases: ["harga usang"], category: "price",
    meaning: "Harga terakhir yang sudah terlalu lama untuk menggambarkan nilai sekarang. Iuno tetap memakainya untuk menghitung nilai portofoliomu, tetapi menandainya.",
    example: "Portofolio Rp5.000.000 yang memakai harga tiga minggu lalu bisa saja sekarang bernilai Rp4.700.000 atau Rp5.200.000.",
    misunderstanding: "Nilai yang tidak bergerak belum tentu stabil. Bisa jadi harganya hanya belum diperbarui.",
  },
  "corporate-action": {
    term: "Aksi korporasi", aliases: ["corporate action", "saham bonus", "reverse split"], category: "price",
    meaning: "Keputusan penerbit yang mengubah kepemilikanmu tanpa kamu bertransaksi, misalnya stock split, saham bonus, pembagian unit reksa dana, dan jatuh tempo obligasi.",
    example: "Dengan satu saham bonus untuk setiap 10 lembar, 100 lembar bermodal Rp1.000.000 menjadi 110 lembar. Modalnya tetap, jadi rata-ratanya turun dari Rp10.000 ke sekitar Rp9.091.",
    misunderstanding: "Harga yang turun setelahnya belum tentu kerugian. Kalau aksinya belum dicatat, nilainya terlihat jatuh padahal unitmu bertambah.",
  },
  "stock-split": {
    term: "Stock split", aliases: ["pemecahan saham"], category: "price",
    meaning: "Pemecahan satu saham menjadi beberapa saham. Jumlah sahammu bertambah dan harganya turun sebanding, jadi nilainya tidak berubah karena pemecahan itu sendiri.",
    example: "Satu saham seharga Rp10.000 dipecah menjadi lima saham seharga Rp2.000. Nilainya tetap Rp10.000.",
    misunderstanding: "Saham yang bertambah bukan keuntungan, dan harga yang lebih kecil bukan diskon.",
  },

  coupon: {
    term: "Kupon", aliases: ["coupon"], category: "bond",
    meaning: "Bunga yang dibayar penerbit obligasi secara berkala, dihitung dari pokoknya.",
    example: "Kupon 6% dari pokok Rp5.000.000 adalah Rp300.000 setahun, atau Rp25.000 sebulan kalau dibayar bulanan. Pajaknya belum dipotong.",
    misunderstanding: "Kupon dihitung dari pokok, bukan dari harga belimu. Kalau kamu membeli di atas pokok, hasilmu lebih kecil dari angka kuponnya.",
  },
  principal: {
    term: "Pokok obligasi", aliases: ["nilai pokok", "nilai nominal", "face value"], category: "bond",
    meaning: "Jumlah yang dikembalikan penerbit saat jatuh tempo, dan dasar untuk menghitung kupon. Harga obligasi biasanya ditulis dalam persen dari pokok ini.",
    example: "Harga 98,5% untuk pokok Rp1.000.000 berarti kamu membayar Rp985.000 dan menerima Rp1.000.000 saat jatuh tempo.",
    misunderstanding: "Pokok bukan harga jual. Kalau dijual sebelum jatuh tempo, yang kamu terima mengikuti harga saat itu.",
  },
  maturity: {
    term: "Jatuh tempo", aliases: ["maturity"], category: "bond",
    meaning: "Tanggal saat penerbit obligasi mengembalikan pokoknya.",
    example: "Obligasi dengan pokok Rp1.000.000 mengembalikan Rp1.000.000 di tanggal jatuh temponya, walaupun hari ini harganya Rp940.000.",
    misunderstanding: "Kamu tidak selalu harus menunggu jatuh tempo. Obligasi yang diperdagangkan bisa dijual lebih awal, tetapi harganya bisa di bawah pokok.",
  },
  "yield-to-maturity": {
    term: "Yield to maturity", aliases: ["YTM", "yield"], category: "bond",
    meaning: "Perkiraan hasil per tahun kalau obligasi dibeli pada harga sekarang dan disimpan sampai jatuh tempo, dengan anggapan semua kupon dibayar. Angkanya sebelum pajak.",
    example: "Obligasi dengan pokok Rp1.000.000, kupon 6% yang dibayar dua kali setahun, dan sisa waktu tiga tahun dibeli seharga Rp950.000. Yield to maturity-nya sekitar 7,9%, karena kamu juga mendapat Rp50.000 saat jatuh tempo.",
    misunderstanding: "Ini bukan hasil yang dijanjikan. Angkanya tercapai kalau obligasinya disimpan sampai akhir, semua pembayaran lancar, dan kuponnya bisa ditanam lagi dengan hasil yang sama.",
  },
  "current-yield": {
    term: "Current yield", aliases: ["kupon dibanding harga"], category: "bond",
    meaning: "Kupon setahun dibanding harga obligasi sekarang, sebelum pajak. Selisih antara harga beli dan pokok yang kembali tidak ikut dihitung.",
    example: "Kupon Rp60.000 setahun dengan harga Rp950.000 berarti current yield sekitar 6,32%.",
    misunderstanding: "Ini bukan hasil lengkap. Untuk obligasi yang dibeli di atas pokok, angkanya lebih tinggi dari hasil sebenarnya, karena pokok yang kembali lebih kecil dari harga belinya.",
  },
  duration: {
    term: "Durasi", aliases: ["duration"], category: "bond",
    meaning: "Ukuran kepekaan harga obligasi terhadap suku bunga, dalam tahun. Makin panjang durasinya, makin besar perubahan harganya saat bunga berubah.",
    example: "Dengan durasi lima tahun, obligasi Rp10.000.000 turun kira-kira 5% atau Rp500.000 saat yield naik 1 poin persentase.",
    misunderstanding: "Durasi bukan sisa waktu sampai jatuh tempo. Kupon yang diterima lebih awal membuat durasi lebih pendek dari sisa waktunya.",
  },
  "rate-rise-effect": {
    term: "Pengaruh kenaikan bunga", aliases: ["risiko suku bunga", "interest rate risk"], category: "bond",
    meaning: "Perkiraan perubahan nilai obligasi kalau yield naik 1 poin persentase. Iuno menghitung ulang semua pembayaran yang tersisa dengan yield yang baru.",
    example: "Obligasi Rp1.000.000 dengan kupon 6%, sisa lima tahun, dan yield 6% turun sekitar 4,2% atau Rp42.000 saat yield menjadi 7%.",
    misunderstanding: "Kenaikan bunga tidak mengurangi pokok atau kupon obligasi berkupon tetap. Yang turun adalah harganya kalau kamu menjual sebelum jatuh tempo.",
  },
  "credit-rating": {
    term: "Peringkat utang", aliases: ["rating", "credit rating", "peringkat obligasi"], category: "bond",
    meaning: "Penilaian lembaga pemeringkat tentang kemampuan penerbit membayar utangnya, dari AAA sebagai yang tertinggi sampai D untuk yang gagal bayar.",
    example: "Dua obligasi Rp1.000.000 bisa membayar kupon 6% dan 10%. Selisih Rp40.000 setahun itu sering menjadi imbalan untuk risiko gagal bayar yang lebih tinggi.",
    misunderstanding: "Peringkat tinggi bukan jaminan. Peringkat bisa diturunkan, dan sering baru berubah setelah kondisi penerbitnya memburuk.",
  },
  default: {
    term: "Gagal bayar", aliases: ["risiko kredit"], category: "bond",
    meaning: "Keadaan saat penerbit obligasi tidak membayar kupon atau pokok sesuai jadwal. Uangnya bisa kembali terlambat, sebagian, atau tidak sama sekali.",
    example: "Kalau hanya 40% pokok yang kembali, obligasi Rp10.000.000 menyisakan Rp4.000.000. Kupon 10% setahun tidak cukup untuk menutup kerugian itu.",
    misunderstanding: "Kupon yang jauh lebih tinggi bukan bonus. Biasanya itu imbalan karena risiko gagal bayarnya juga lebih tinggi.",
  },

  return: {
    term: "Return", aliases: ["imbal hasil"], category: "result",
    meaning: "Perubahan nilai dalam persen selama satu periode. Return portofoliomu dihitung per hari lalu dirangkai, supaya setoran dan penarikan tidak ikut terhitung sebagai hasil. Return saham di perbandingan belum termasuk dividen.",
    example: "Rp10.000.000 yang menjadi Rp10.800.000 dalam setahun, tanpa setoran baru, punya return 8%.",
    misunderstanding: "Nilai portofolio yang naik belum tentu berarti untung. Kalau kamu menyetor Rp2.000.000 dan nilainya hanya naik Rp1.500.000, investasimu rugi Rp500.000.",
  },
  "annualized-return": {
    term: "Return per tahun", aliases: ["CAGR", "return tahunan", "annualized return"], category: "result",
    meaning: "Return beberapa tahun yang disetarakan ke satu tahun, seolah tumbuh sama cepat setiap tahun.",
    example: "Rp10.000.000 yang menjadi Rp13.310.000 dalam tiga tahun tumbuh 10% per tahun, bukan 33,1% dibagi tiga.",
    misunderstanding: "Ini bukan hasil yang terjadi setiap tahun. Return 10% per tahun bisa berasal dari satu tahun yang naik tajam dan tahun lain yang turun.",
  },
  dividend: {
    term: "Dividen", aliases: ["dividend"], category: "result",
    meaning: "Bagian laba yang dibagikan perusahaan kepada pemegang sahamnya. Besarnya bisa berubah dan bisa juga tidak ada.",
    example: "100 lembar saham dengan dividen Rp200 per lembar memberi Rp20.000 sebelum pajak.",
    misunderstanding: "Dividen bukan tambahan yang gratis. Harga saham biasanya turun kira-kira sebesar dividennya setelah hak dividen itu lewat.",
  },
  "cost-basis": {
    term: "Modal", aliases: ["cost basis", "biaya perolehan"], category: "result",
    meaning: "Uang yang kamu keluarkan untuk unit yang masih kamu miliki, termasuk biaya dan pajak pembeliannya.",
    example: "Membeli Rp1.000.000 dengan biaya Rp1.500 membuat modalnya Rp1.001.500.",
    misunderstanding: "Modal bukan nilai sekarang. Harga yang naik atau turun tidak mengubah modalmu.",
  },
  "average-cost": {
    term: "Biaya rata-rata per unit", aliases: ["harga rata-rata", "average cost", "average price"], category: "result",
    meaning: "Modal dibagi jumlah unit yang masih kamu miliki. Biaya pembelian ikut dihitung, jadi angkanya sedikit di atas harga belinya.",
    example: "100 unit seharga Rp1.000 ditambah 100 unit seharga Rp1.200 punya rata-rata Rp1.100 per unit, belum termasuk biaya.",
    misunderstanding: "Menurunkan rata-rata tidak memperbaiki investasinya. Kerugian dalam Rupiah tetap ada, dan uang yang berisiko bertambah.",
  },
  "unrealized-gain": {
    term: "Laba belum direalisasi", aliases: ["unrealized", "laba belum terealisasi", "rugi belum direalisasi", "floating loss", "floating profit"], category: "result",
    meaning: "Selisih nilai sekarang dengan modal untuk unit yang masih kamu miliki. Angkanya berubah selama belum dijual.",
    example: "Modal Rp1.000.000 dengan nilai sekarang Rp1.150.000 berarti laba belum direalisasi Rp150.000.",
    misunderstanding: "Ini belum menjadi uang. Angkanya bisa hilang sebelum dijual, dan biaya serta pajak penjualannya belum dikurangi.",
  },
  "realized-gain": {
    term: "Laba direalisasi", aliases: ["realized", "laba terealisasi", "rugi direalisasi", "capital gain"], category: "result",
    meaning: "Selisih hasil jual dengan modal untuk unit yang sudah dijual. Biaya dan pajak penjualannya sudah dikurangi, dan unit yang dibeli lebih dulu dianggap terjual lebih dulu.",
    example: "Unit bermodal Rp500.000 yang dijual Rp580.000 dengan biaya Rp2.000 memberi laba Rp78.000.",
    misunderstanding: "Angka yang bagus di sini belum menggambarkan seluruh portofolio. Kerugian dari unit yang belum dijual tidak terlihat di dalamnya.",
  },
  "net-deposits": {
    term: "Setoran bersih", aliases: ["net deposit"], category: "result",
    meaning: "Uang yang kamu setor dikurangi yang kamu tarik selama satu periode. Angka ini memisahkan uang tambahanmu dari hasil investasinya.",
    example: "Menyetor Rp3.000.000 lalu menarik Rp500.000 berarti setoran bersih Rp2.500.000. Kalau nilai portofolio naik Rp2.700.000, hasil investasinya Rp200.000.",
    misunderstanding: "Grafik nilai yang naik belum tentu karena investasinya berhasil. Bisa jadi karena kamu rajin menyetor.",
  },
  benchmark: {
    term: "Tolok ukur", aliases: ["benchmark"], category: "result",
    meaning: "Pembanding untuk menilai kinerja, misalnya indeks saham. Instrumen sebaiknya dibandingkan dengan tolok ukur yang sejenis.",
    example: "Reksa dana yang naik 6% menambah Rp600.000 ke Rp10.000.000. Kalau tolok ukurnya naik 9%, pembandingnya Rp900.000.",
    misunderstanding: "Mengalahkan tolok ukur bukan berarti untung. Turun 5% saat tolok ukurnya turun 8% tetap rugi.",
  },
  "excess-return": {
    term: "Selisih dengan tolok ukur", aliases: ["excess return"], category: "result",
    meaning: "Return per tahun sebuah instrumen dikurangi return tolok ukurnya pada hari-hari yang sama, dalam poin persentase. Positif berarti instrumennya lebih tinggi.",
    example: "Return 8% dengan tolok ukur 6% berarti selisihnya 2 poin persentase, atau Rp200.000 dari Rp10.000.000.",
    misunderstanding: "Ini bukan alpha dan belum memperhitungkan risiko. Selisihnya bisa positif hanya karena risikonya lebih besar.",
  },
  "positive-months": {
    term: "Bulan yang naik", aliases: ["bulan positif"], category: "result",
    meaning: "Bagian dari 36 bulan penuh terakhir yang harganya naik, dalam persen.",
    example: "27 dari 36 bulan naik berarti 75%. Kalau setiap kenaikan menambah Rp10.000 dan setiap penurunan mengurangi Rp40.000, hasilnya tetap rugi Rp90.000.",
    misunderstanding: "Sering naik bukan berarti untung. Beberapa penurunan besar bisa menghapus banyak kenaikan kecil.",
  },
  compounding: {
    term: "Bunga majemuk", aliases: ["compounding", "compound interest"], category: "result",
    meaning: "Hasil yang ikut menghasilkan lagi karena tidak diambil. Pengaruhnya baru terasa dalam waktu panjang.",
    example: "Rp10.000.000 dengan hasil 6% setahun menjadi sekitar Rp17.908.000 dalam 10 tahun. Kalau hasilnya diambil setiap tahun, jumlahnya Rp16.000.000.",
    misunderstanding: "Kerugian juga berantai. Turun 10% lalu naik 10% menyisakan 99%, bukan kembali ke 100%.",
  },
  inflation: {
    term: "Inflasi", aliases: ["inflation"], category: "result",
    meaning: "Kenaikan harga barang dan jasa secara umum. Kalau hasil investasi di bawah inflasi, daya beli uangnya berkurang.",
    example: "Dengan inflasi 3%, belanjaan Rp1.000.000 menjadi Rp1.030.000 setahun kemudian. Uang yang tumbuh 2% baru menjadi Rp1.020.000.",
    misunderstanding: "Uang yang jumlahnya tetap bukan berarti nilainya tetap. Yang bisa dibeli dengannya makin sedikit.",
  },

  volatility: {
    term: "Volatilitas", aliases: ["volatil"], category: "risk",
    meaning: "Seberapa besar harga naik turun dalam satu periode. Makin tinggi, makin bergejolak. Untuk instrumen, Iuno menghitungnya dari perubahan harga setiap minggu; untuk portofoliomu, dari setiap hari kerja.",
    example: "Dengan volatilitas 20% setahun, hasil dari Rp10.000.000 biasanya bergeser sampai sekitar Rp2.000.000 di atas atau di bawah rata-ratanya. Kadang jauh lebih besar.",
    misunderstanding: "Volatilitas bukan kerugian. Kenaikan dan penurunan sama-sama menaikkan angkanya, dan arahnya tidak terlihat dari sini.",
  },
  "max-drawdown": {
    term: "Penurunan terdalam", aliases: ["drawdown", "max drawdown", "maximum drawdown"], category: "risk",
    meaning: "Penurunan terbesar dari titik tertinggi ke titik terendah sesudahnya dalam satu periode. Ini menunjukkan apa yang pernah terjadi, bukan batas kerugian berikutnya.",
    example: "Rp10.000.000 naik ke Rp12.000.000, lalu turun ke Rp9.000.000. Penurunan terdalamnya 25%, dihitung dari Rp12.000.000.",
    misunderstanding: "Ini tidak dihitung dari uang yang kamu setor. Di contoh itu ruginya dari modal hanya 10%, tetapi yang dirasakan adalah turun 25% dari puncaknya.",
  },
  "risk-level": {
    term: "Tingkat risiko", aliases: ["risk level"], category: "risk",
    meaning: "Angka 1 sampai 7 untuk membandingkan risiko antarinstrumen. Angka 1 paling rendah.",
    example: "Rp5.000.000 di tingkat 1 biasanya bergeser puluhan ribu rupiah dalam sebulan. Di tingkat 6, ratusan ribu rupiah dalam sebulan masih biasa.",
    misunderstanding: "Tingkat 1 bukan berarti tanpa risiko. Angkanya untuk membandingkan, bukan untuk menjamin.",
  },
  "risk-profile": {
    term: "Profil risiko", aliases: ["risk profile"], category: "risk",
    meaning: "Gambaran seberapa besar risiko yang mampu dan mau kamu tanggung. Iuno memakai nilai terendah dari kemampuan dan kemauan sebagai batas.",
    example: "Rugi Rp3.000.000 mungkin masih sanggup ditanggung keuanganmu, tetapi membuatmu panik. Dengan kemampuan 70 dan kemauan 40, batasnya 40.",
    misunderstanding: "Ini bukan nilai ujian. Skor tinggi tidak lebih baik, dan hasilnya bisa berubah saat keadaanmu berubah.",
  },
  diversification: {
    term: "Diversifikasi", aliases: ["penyebaran risiko"], category: "risk",
    meaning: "Menyebar uang ke beberapa jenis aset dan penerbit, supaya kerugian di satu tempat tidak menentukan semuanya. Diversifikasi mengurangi risiko, tetapi tidak menghilangkannya.",
    example: "Rp10.000.000 di satu saham yang turun 50% menyisakan Rp5.000.000. Dibagi rata ke lima saham dan hanya satu yang turun 50%, tersisa Rp9.000.000.",
    misunderstanding: "Punya banyak produk belum tentu tersebar. Tiga reksa dana saham bisa berisi saham yang hampir sama.",
  },
  concentration: {
    term: "Konsentrasi", aliases: ["risiko konsentrasi"], category: "risk",
    meaning: "Porsi portofolio yang bergantung pada satu instrumen, penerbit, atau kelas aset. Batasnya bisa kamu atur di Pengaturan.",
    example: "Rp7.000.000 dari Rp10.000.000 di satu penerbit berarti porsinya 70%. Kalau bagian itu turun 30%, seluruh portofolio turun 21%.",
    misunderstanding: "Kenaikan tidak membuat porsi yang besar menjadi aman. Justru kenaikannya yang sering membuat porsinya membesar tanpa terasa.",
  },
  liquidity: {
    term: "Likuiditas", aliases: ["likuid"], category: "risk",
    meaning: "Seberapa cepat sesuatu bisa diubah menjadi uang tanpa menurunkan harganya terlalu banyak.",
    example: "Saham yang hanya diperdagangkan Rp5.000.000 sehari sulit dijual Rp3.000.000 sekaligus tanpa menurunkan harganya.",
    misunderstanding: "Bisa dijual setiap hari bukan berarti uangnya langsung diterima, atau harganya sesuai harapanmu.",
  },
  "lock-up": {
    term: "Masa kunci", aliases: ["lock-up", "lock up", "holding period"], category: "risk",
    meaning: "Waktu setelah membeli ketika instrumennya belum bisa dijual.",
    example: "Rp5.000.000 yang dibeli bulan Januari dengan masa kunci tiga bulan baru bisa dijual bulan April, walaupun uangnya dibutuhkan bulan Februari.",
    misunderstanding: "Masa kunci bukan jatuh tempo. Setelah selesai kamu boleh menjual, tetapi harganya mengikuti pasar.",
  },

  "emergency-fund": {
    term: "Dana darurat", aliases: ["emergency fund"], category: "plan",
    meaning: "Uang untuk kebutuhan mendadak yang disimpan terpisah dari investasi dan mudah dicairkan. Kalau tidak kamu isi sendiri, Iuno memakai target 3 kali pengeluaran bulanan.",
    example: "Dengan pengeluaran Rp3.000.000 sebulan, target tiga bulan berarti Rp9.000.000.",
    misunderstanding: "Dana darurat tidak perlu menghasilkan banyak. Tugasnya tersedia saat dibutuhkan, juga ketika pasar sedang turun.",
  },
  "liquidity-need": {
    term: "Kebutuhan likuiditas", aliases: [], category: "plan",
    meaning: "Uang yang harus tetap mudah diambil karena bisa terpakai lebih awal. Di sebuah tujuan, ini bagian dari targetnya. Di kondisi keuanganmu, ini kebutuhan dekat di luar dana darurat.",
    example: "Dari target Rp20.000.000, uang muka Rp5.000.000 mungkin dibayar lebih dulu. Kebutuhan likuiditasnya Rp5.000.000.",
    misunderstanding: "Ini bukan dana darurat. Kebutuhan ini sudah bisa diperkirakan, sedangkan dana darurat untuk yang tidak terduga.",
  },
  "free-cash": {
    term: "Kas bebas", aliases: [], category: "plan",
    meaning: "Uang tunai dan tabunganmu di luar dana darurat. Iuno meminta kamu memastikannya sendiri, karena rekeningmu tidak tersambung.",
    example: "Kas bebas Rp3.000.000 dengan kebutuhan likuiditas Rp1.000.000 menyisakan Rp2.000.000 yang bisa dipertimbangkan.",
    misunderstanding: "Saldo rekening bukan kas bebas. Dana darurat dan tagihan yang belum jatuh tempo sering masih ada di dalamnya.",
  },
  "cash-buffer": {
    term: "Cadangan kas", aliases: ["cash buffer"], category: "plan",
    meaning: "Jumlah yang selalu kamu sisakan setiap kali berinvestasi. Kamu mengaturnya di Pengaturan, dan Iuno menguranginya sebelum menghitung dana yang bisa diinvestasikan.",
    example: "Rp2.000.000 dikurangi pembelian lain Rp500.000 dan cadangan kas Rp300.000 menyisakan Rp1.200.000.",
    misunderstanding: "Ini tidak menggantikan dana darurat. Cadangan kas hanya menjaga supaya satu pembelian tidak menghabiskan uangmu.",
  },
  "price-reserve": {
    term: "Cadangan harga", aliases: ["price buffer"], category: "plan",
    meaning: "Uang yang disisihkan karena harga bisa naik sebelum pesanan diproses. Iuno memakai 3% untuk saham. Reksa dana dibeli menurut nominal, jadi tidak membutuhkannya.",
    example: "Untuk saham seharga Rp1.000.000, Iuno menyisihkan Rp30.000 dan menghitung biayanya dari Rp1.030.000.",
    misunderstanding: "Ini bukan biaya. Kalau harganya tidak naik, uangnya tetap milikmu.",
  },
  "required-contribution": {
    term: "Kontribusi yang dibutuhkan", aliases: ["setoran yang dibutuhkan"], category: "plan",
    meaning: "Setoran sama besar setiap bulan supaya targetnya terkumpul tepat waktu. Di daftar tujuan, hasil investasinya dianggap 0% supaya rencananya tidak bergantung pada harapan.",
    example: "Target Rp12.000.000 yang sudah terkumpul Rp3.000.000 dan tersisa 18 bulan butuh Rp500.000 sebulan.",
    misunderstanding: "Ini bukan tagihan. Kalau terlalu berat, tanggal atau targetnya bisa diubah.",
  },
  "investment-horizon": {
    term: "Jangka waktu investasi", aliases: ["horizon investasi", "horizon"], category: "plan",
    meaning: "Lama uang bisa ditinggal sampai dibutuhkan. Makin pendek, makin sedikit waktu untuk pulih dari penurunan.",
    example: "Uang kuliah Rp8.000.000 yang dibayar enam bulan lagi punya jangka waktu enam bulan, walaupun kamu berniat berinvestasi puluhan tahun.",
    misunderstanding: "Yang dihitung bukan usiamu atau lamanya kamu ingin berinvestasi, tetapi kapan uang itu dipakai.",
  },
  "asset-class": {
    term: "Kelas aset", aliases: ["asset class", "jenis aset"], category: "plan",
    meaning: "Kelompok investasi yang sifatnya mirip, misalnya kas, pasar uang, obligasi, dan saham. Risiko dan jangka waktu yang cocok berbeda untuk tiap kelas.",
    example: "Rp4.000.000 di tiga reksa dana saham dan Rp6.000.000 di pasar uang tetap dua kelas aset, yaitu 40% dan 60%.",
    misunderstanding: "Nama produk tidak selalu menunjukkan kelasnya. Yang menentukan adalah isinya.",
  },
  "asset-allocation": {
    term: "Alokasi aset", aliases: ["asset allocation", "alokasi", "target alokasi"], category: "plan",
    meaning: "Pembagian uang ke beberapa kelas aset, misalnya kas, obligasi, dan saham.",
    example: "Rp6.000.000 di obligasi dan Rp4.000.000 di saham berarti alokasinya 60% dan 40%.",
    misunderstanding: "Tidak ada satu pembagian yang tepat untuk semua orang. Waktu, kebutuhan, dan risiko yang sanggup ditanggung berbeda-beda.",
  },
  "allocation-drift": {
    term: "Selisih alokasi", aliases: ["pergeseran alokasi", "allocation drift"], category: "plan",
    meaning: "Porsi sekarang dikurangi target, dalam poin persentase. Selisih sampai 5 poin dianggap wajar di Iuno, karena harga memang bergerak setiap hari.",
    example: "Target saham 40% dari Rp10.000.000 adalah Rp4.000.000. Kalau sekarang nilainya Rp4.800.000, selisihnya 8 poin persentase.",
    misunderstanding: "Selisih bukan perintah untuk menjual. Setoran berikutnya ke kelas yang kurang juga bisa mengecilkannya.",
  },
  rebalancing: {
    term: "Rebalancing", aliases: ["penyeimbangan ulang", "rebalance"], category: "plan",
    meaning: "Mengembalikan porsi tiap kelas aset ke targetnya setelah bergeser karena perubahan harga.",
    example: "Target 50:50 dari Rp10.000.000 bergeser menjadi saham Rp6.000.000 dan obligasi Rp4.000.000. Memindahkan Rp1.000.000 mengembalikan porsinya.",
    misunderstanding: "Tujuannya menjaga risiko, bukan mengejar hasil tertinggi. Terlalu sering melakukannya hanya menambah biaya.",
  },
  "periodic-investing": {
    term: "Investasi berkala", aliases: ["dollar cost averaging", "DCA", "nabung rutin"], category: "plan",
    meaning: "Menginvestasikan jumlah yang sama secara rutin. Harga belinya jadi tersebar, tetapi cara ini tidak mencegah kerugian.",
    example: "Rp500.000 di NAB Rp1.000 lalu Rp500.000 di NAB Rp800 menjadi 500 dan 625 unit, dengan rata-rata sekitar Rp889 per unit.",
    misunderstanding: "Rutin bukan berarti pasti untung. Kalau harganya terus turun, nilainya tetap di bawah uang yang disetor.",
  },
  "candidate-score": {
    term: "Skor kandidat", aliases: ["skor rekomendasi"], category: "plan",
    meaning: "Angka 0 sampai 100 untuk mengurutkan instrumen sejenis yang sudah lolos semua batasmu. Data yang tidak diketahui tidak memberi poin.",
    example: "Dua reksa dana dengan minimum pembelian Rp10.000 bisa mendapat skor 80 dan 65, misalnya karena biaya dan kelengkapan datanya berbeda.",
    misunderstanding: "Skor tinggi bukan peluang untung. Skor 70 untuk saham juga tidak bisa dibandingkan dengan 70 untuk pasar uang.",
  },
  confidence: {
    term: "Keyakinan", aliases: ["tingkat keyakinan", "confidence"], category: "plan",
    meaning: "Seberapa lengkap dan baru data di balik sebuah rekomendasi.",
    example: "Rekomendasi untuk Rp1.000.000 dengan keyakinan rendah berarti sebagian datanya kosong atau lama, bukan bahwa Rp1.000.000 itu akan rugi.",
    misunderstanding: "Ini bukan peluang untung. Rekomendasi dengan keyakinan tinggi tetap bisa rugi.",
  },

  "price-to-earnings": {
    term: "PER", aliases: ["price to earnings", "price earning ratio", "P/E"], category: "market",
    meaning: "Harga saham dibanding laba per sahamnya. Angkanya berguna untuk membandingkan perusahaan yang sejenis, bukan perusahaan dari industri berbeda.",
    example: "Harga Rp5.000 dengan laba Rp250 per saham berarti PER 20 kali.",
    misunderstanding: "PER rendah bukan otomatis murah. Labanya bisa sedang tinggi sesaat, atau diperkirakan turun.",
  },
  "price-to-book": {
    term: "PBV", aliases: ["price to book"], category: "market",
    meaning: "Harga saham dibanding nilai buku per sahamnya, yaitu aset dikurangi utang.",
    example: "Harga Rp3.000 dengan nilai buku Rp1.500 per saham berarti PBV 2 kali.",
    misunderstanding: "PBV di bawah 1 belum tentu murah. Pasar bisa menilai asetnya tidak sebesar yang tercatat.",
  },
  "return-on-equity": {
    term: "ROE", aliases: ["return on equity"], category: "market",
    meaning: "Laba bersih dibanding modal pemegang saham. Utang yang besar juga bisa membuat angkanya tinggi.",
    example: "Laba Rp15 miliar dengan modal Rp100 miliar berarti ROE 15%.",
    misunderstanding: "ROE bukan hasil yang kamu terima. Hasilmu bergantung pada harga belimu, harga jualnya, dan dividennya.",
  },
  "debt-to-equity": {
    term: "DER", aliases: ["debt to equity"], category: "market",
    meaning: "Utang dibanding modal perusahaan. Makin tinggi, makin besar bagian usahanya yang dibiayai utang.",
    example: "Utang Rp80 miliar dengan modal Rp100 miliar berarti DER 0,8 kali.",
    misunderstanding: "Angkanya tidak bisa dibandingkan antarindustri. DER bank jauh lebih tinggi karena simpanan nasabah dihitung sebagai utang.",
  },
  "stock-index": {
    term: "IHSG", aliases: ["indeks harga saham gabungan"], category: "market",
    meaning: "Indeks harga saham gabungan, yaitu ukuran pergerakan harga saham yang tercatat di Bursa Efek Indonesia.",
    example: "IHSG yang naik 5% tidak berarti Rp1.000.000 di satu saham menjadi Rp1.050.000. Saham itu sendiri bisa saja turun.",
    misunderstanding: "IHSG tidak menggambarkan semua saham sama rata. Perusahaan besar jauh lebih menentukan pergerakannya.",
  },
  "policy-rate": {
    term: "BI-Rate", aliases: ["BI Rate", "suku bunga acuan"], category: "market",
    meaning: "Suku bunga acuan yang ditetapkan Bank Indonesia. Bunga simpanan, bunga pinjaman, dan harga obligasi cenderung mengikuti perubahannya.",
    example: "Kalau bunga pinjaman ikut naik 1 poin persentase, bunga setahun untuk utang Rp50.000.000 bertambah sekitar Rp500.000.",
    misunderstanding: "Bunga lain tidak langsung berubah sebesar itu. Bunga simpanan dan pinjaman menyesuaikan dengan waktu dan besar yang berbeda.",
  },
  "deposit-insurance": {
    term: "LPS", aliases: ["lembaga penjamin simpanan"], category: "market",
    meaning: "Lembaga Penjamin Simpanan, yang menjamin simpanan di bank dengan batas dan syarat tertentu. Reksa dana, saham, dan obligasi tidak dijamin LPS.",
    example: "Simpanan Rp50.000.000 bisa dijamin selama syaratnya terpenuhi, misalnya bunganya tidak melebihi batas LPS. Rp50.000.000 di reksa dana tidak dijamin.",
    misunderstanding: "Reksa dana yang dibeli lewat bank tetap tidak dijamin. Yang dijamin adalah simpanannya, bukan semua yang dijual bank.",
  },
} satisfies Record<string, Explanation>;

export type TermId = keyof typeof EXPLANATIONS;
export type Term = Explanation & Readonly<{ id: TermId }>;

/** In the order in which it is best read: each category together, the basics first. */
export const GLOSSARY: readonly Term[] = Object.entries(EXPLANATIONS).map(([id, explanation]) => ({ id: id as TermId, ...explanation }));

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The terms that a search means, best match first: those whose name starts with
 * it, then whose name has it further on, then those that only mention it. Only
 * from the start of a word, or "bunga" would find "gabungan". An empty search
 * finds everything, in the usual order.
 */
export function searchGlossary(search: string): readonly Term[] {
  const wanted = plain(search);
  if (wanted === "") return GLOSSARY;
  const has = (text: string) => ` ${plain(text)}`.includes(` ${wanted}`);
  const ranked = GLOSSARY.flatMap((term) => {
    const names = [term.term, ...term.aliases];
    const rank = names.some((name) => plain(name).startsWith(wanted)) ? 0 : names.some(has) ? 1 : [term.meaning, term.example, term.misunderstanding].some(has) ? 2 : null;
    return rank === null ? [] : { term, rank };
  });
  return ranked.sort((left, right) => left.rank - right.rank).map(({ term }) => term);
}

/** Something that a user may want to have explained, in the words of Iuno. */
export type GlossaryEntry = Readonly<{ term: string; aliases: readonly string[]; meaning: string }>;

/**
 * The only source for questions about terms, so that a model does not have to
 * know anything by itself. Whatever is missing here is answered with "belum ada
 * di daftar istilah".
 */
export const GLOSSARY: readonly GlossaryEntry[] = [
  { term: "NAB", aliases: ["NAV", "nilai aktiva bersih"], meaning: "Nilai aktiva bersih per unit, yaitu harga satu unit reksa dana. Dihitung dari nilai seluruh aset reksa dana dikurangi kewajibannya, lalu dibagi jumlah unit. Umumnya terbit sekali setiap hari bursa." },
  { term: "Reksa dana", aliases: ["reksadana"], meaning: "Dana dari banyak orang yang dikelola manajer investasi. Kamu memiliki unitnya, dan nilainya mengikuti aset di dalamnya. Reksa dana bukan simpanan bank dan tidak dijamin LPS." },
  { term: "Reksa dana pasar uang", aliases: ["RDPU"], meaning: "Reksa dana yang berisi deposito dan surat utang yang jatuh tempo kurang dari satu tahun. Nilainya jarang turun, tetapi tidak dijamin." },
  { term: "Reksa dana obligasi", aliases: ["reksa dana pendapatan tetap", "RDPT"], meaning: "Reksa dana yang sebagian besar berisi obligasi. Nilainya bisa turun saat suku bunga naik atau saat penerbit obligasi gagal bayar. Disebut juga reksa dana pendapatan tetap, walaupun hasilnya tidak tetap." },
  { term: "Reksa dana saham", aliases: ["RDS"], meaning: "Reksa dana yang sebagian besar berisi saham. Nilainya bisa turun tajam dan butuh waktu bertahun-tahun untuk pulih." },
  { term: "Saham", aliases: [], meaning: "Bukti kepemilikan atas sebagian perusahaan. Harganya mengikuti jual beli di bursa, dan pemegangnya bisa mendapat dividen." },
  { term: "Obligasi", aliases: ["surat utang", "bond"], meaning: "Surat utang. Kamu meminjamkan uang ke penerbitnya, mendapat kupon secara berkala, dan mendapat pokoknya kembali saat jatuh tempo selama penerbitnya mampu membayar." },
  { term: "SBN", aliases: ["surat berharga negara", "SBN ritel", "ORI", "sukuk ritel"], meaning: "Surat berharga negara, yaitu surat utang yang diterbitkan pemerintah. SBN ritel dijual untuk perorangan. Pembayarannya dijamin negara, tetapi harganya bisa turun kalau dijual sebelum jatuh tempo." },
  { term: "Kupon", aliases: ["coupon"], meaning: "Bunga yang dibayar penerbit obligasi secara berkala, dihitung dari pokoknya." },
  { term: "Jatuh tempo", aliases: ["maturity"], meaning: "Tanggal saat penerbit obligasi mengembalikan pokoknya." },
  { term: "Yield to maturity", aliases: ["YTM", "yield"], meaning: "Perkiraan hasil per tahun kalau obligasi dibeli pada harga sekarang dan disimpan sampai jatuh tempo, dengan anggapan semua kupon dibayar. Angkanya sebelum pajak." },
  { term: "Durasi", aliases: ["duration"], meaning: "Ukuran kepekaan harga obligasi terhadap suku bunga, dalam tahun. Makin panjang durasinya, makin besar perubahan harganya saat bunga berubah." },
  { term: "Dividen", aliases: ["dividend"], meaning: "Bagian laba yang dibagikan perusahaan kepada pemegang sahamnya. Besarnya bisa berubah dan bisa juga tidak ada." },
  { term: "Diversifikasi", aliases: ["penyebaran risiko"], meaning: "Menyebar uang ke beberapa jenis aset dan penerbit, supaya kerugian di satu tempat tidak menentukan semuanya. Diversifikasi mengurangi risiko, tetapi tidak menghilangkannya." },
  { term: "Likuiditas", aliases: ["likuid"], meaning: "Seberapa cepat sesuatu bisa diubah menjadi uang tanpa menurunkan harganya terlalu banyak." },
  { term: "Volatilitas", aliases: ["volatil"], meaning: "Seberapa besar harga naik turun dalam satu periode. Makin tinggi, makin bergejolak." },
  { term: "Penurunan terdalam", aliases: ["drawdown", "max drawdown", "maximum drawdown"], meaning: "Penurunan terbesar dari titik tertinggi ke titik terendah sesudahnya dalam satu periode. Ini menunjukkan apa yang pernah terjadi, bukan batas kerugian berikutnya." },
  { term: "Tolok ukur", aliases: ["benchmark"], meaning: "Pembanding untuk menilai kinerja, misalnya indeks saham. Instrumen sebaiknya dibandingkan dengan tolok ukur yang sejenis." },
  { term: "Biaya pengelolaan", aliases: ["expense ratio", "management fee"], meaning: "Biaya tahunan untuk mengelola reksa dana. Biaya ini sudah dipotong di dalam NAB, jadi tidak ditagih terpisah." },
  { term: "PER", aliases: ["price to earnings", "price earning ratio", "P/E"], meaning: "Harga saham dibanding laba per sahamnya. Angkanya berguna untuk membandingkan perusahaan yang sejenis, bukan perusahaan dari industri berbeda." },
  { term: "PBV", aliases: ["price to book"], meaning: "Harga saham dibanding nilai buku per sahamnya, yaitu aset dikurangi utang." },
  { term: "ROE", aliases: ["return on equity"], meaning: "Laba bersih dibanding modal pemegang saham. Utang yang besar juga bisa membuat angkanya tinggi." },
  { term: "DER", aliases: ["debt to equity"], meaning: "Utang dibanding modal perusahaan. Makin tinggi, makin besar bagian usahanya yang dibiayai utang." },
  { term: "Lot", aliases: [], meaning: "Satuan pembelian saham di bursa. Di Bursa Efek Indonesia, satu lot berisi 100 lembar." },
  { term: "IHSG", aliases: ["indeks harga saham gabungan"], meaning: "Indeks harga saham gabungan, yaitu ukuran pergerakan harga saham yang tercatat di Bursa Efek Indonesia." },
  { term: "BI-Rate", aliases: ["BI Rate", "suku bunga acuan"], meaning: "Suku bunga acuan yang ditetapkan Bank Indonesia. Bunga simpanan, bunga pinjaman, dan harga obligasi cenderung mengikuti perubahannya." },
  { term: "Inflasi", aliases: ["inflation"], meaning: "Kenaikan harga barang dan jasa secara umum. Kalau hasil investasi di bawah inflasi, daya beli uangnya berkurang." },
  { term: "LPS", aliases: ["lembaga penjamin simpanan"], meaning: "Lembaga Penjamin Simpanan, yang menjamin simpanan di bank dengan batas dan syarat tertentu. Reksa dana, saham, dan obligasi tidak dijamin LPS." },
  { term: "Stock split", aliases: ["pemecahan saham"], meaning: "Pemecahan satu saham menjadi beberapa saham. Jumlah sahammu bertambah dan harganya turun sebanding, jadi nilainya tidak berubah karena pemecahan itu sendiri." },
  { term: "Dana darurat", aliases: ["emergency fund"], meaning: "Uang untuk kebutuhan mendadak yang disimpan terpisah dari investasi dan mudah dicairkan. Kalau tidak kamu isi sendiri, Iuno memakai target 3 kali pengeluaran bulanan." },
  { term: "Profil risiko", aliases: ["risk profile"], meaning: "Gambaran seberapa besar risiko yang mampu dan mau kamu tanggung. Iuno memakai nilai terendah dari kemampuan dan kemauan sebagai batas." },
  { term: "Alokasi aset", aliases: ["asset allocation", "alokasi"], meaning: "Pembagian uang ke beberapa kelas aset, misalnya kas, obligasi, dan saham." },
  { term: "Rebalancing", aliases: ["penyeimbangan ulang", "rebalance"], meaning: "Mengembalikan porsi tiap kelas aset ke targetnya setelah bergeser karena perubahan harga." },
  { term: "Modal", aliases: ["cost basis", "biaya perolehan"], meaning: "Uang yang kamu keluarkan untuk unit yang masih kamu miliki, termasuk biaya dan pajak pembeliannya." },
  { term: "Laba belum direalisasi", aliases: ["unrealized", "laba belum terealisasi", "rugi belum direalisasi", "floating loss", "floating profit"], meaning: "Selisih nilai sekarang dengan modal untuk unit yang masih kamu miliki. Angkanya berubah selama belum dijual." },
  { term: "Laba direalisasi", aliases: ["realized", "laba terealisasi", "rugi direalisasi", "capital gain"], meaning: "Selisih hasil jual dengan modal untuk unit yang sudah dijual." },
  { term: "Jangka waktu investasi", aliases: ["horizon investasi", "horizon"], meaning: "Lama uang bisa ditinggal sampai dibutuhkan. Makin pendek, makin sedikit waktu untuk pulih dari penurunan." },
  { term: "Investasi berkala", aliases: ["dollar cost averaging", "DCA", "nabung rutin"], meaning: "Menginvestasikan jumlah yang sama secara rutin. Harga belinya jadi tersebar, tetapi cara ini tidak mencegah kerugian." },
  { term: "Bunga majemuk", aliases: ["compounding", "compound interest"], meaning: "Hasil yang ikut menghasilkan lagi karena tidak diambil. Pengaruhnya baru terasa dalam waktu panjang." },
];

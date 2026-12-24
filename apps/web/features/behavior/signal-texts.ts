import type { BehaviorSignalType } from "@iuno/contracts";

type SignalText = {
  /** What happened, not what kind of person does that. */
  name: string;
  /** What Iuno looks for. */
  looksFor: string;
  /** Why it is worth knowing. */
  meaning: string;
};

export const SIGNALS: Record<BehaviorSignalType, SignalText> = {
  fomo: {
    name: "Membeli setelah harga naik tajam",
    looksFor: "Pembelian tak lama setelah harganya naik tajam, saat kamu mencatat perasaan yang mendesak.",
    meaning: "Harga yang baru naik bisa membuat keputusan terasa mendesak. Dengan jeda, kamu bisa memeriksa apakah alasannya masih sama besok.",
  },
  loss_aversion: {
    name: "Cepat menjual saat rugi",
    looksFor: "Penjualan rugi tak lama setelah membeli, sementara ada kepemilikan lama tanpa catatan alasan.",
    meaning: "Kalau rencana jualnya belum tertulis, harga yang turun mudah menjadi satu-satunya alasan untuk menjual.",
  },
  recency_bias: {
    name: "Mengikuti arah harga terakhir",
    looksFor: "Jual beli yang searah dengan harga beberapa bulan terakhir, padahal arah sebelumnya berlawanan atau datar.",
    meaning: "Arah harga beberapa bulan terakhir tidak menunjukkan arah berikutnya. Jangka yang lebih panjang memberi gambaran yang lebih lengkap.",
  },
  risk_drift: {
    name: "Membeli di atas batas risiko",
    looksFor: "Pembelian instrumen dengan tingkat risiko di atas batas di profil risikomu.",
    meaning: "Bisa jadi pilihannya terlalu berisiko untukmu, bisa juga profil risikomu sudah tidak menggambarkan keadaanmu sekarang.",
  },
  budget_drift: {
    name: "Setoran melebihi rencana",
    looksFor: "Setoran bersih sebulan yang melebihi budget investasimu atau sisa pemasukanmu.",
    meaning: "Bisa jadi rencananya perlu diperbarui, bisa juga sebagian uangnya nanti dibutuhkan untuk hal lain.",
  },
};

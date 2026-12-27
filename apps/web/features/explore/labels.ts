import type { FeeSchedule, Instrument, InstrumentFact, InstrumentFacts, LiquidityTerms, MetadataStatus, PriceQuality, TargetDirection } from "@iuno/contracts";
import { formatMoney, formatPercent, signOf } from "@/lib/format";

export const INSTRUMENT_STATUSES: Record<Instrument["status"], string> = {
  active: "Aktif",
  suspended: "Perdagangan dihentikan",
  matured: "Sudah jatuh tempo",
  delisted: "Tidak lagi tercatat",
  unavailable: "Tidak lagi dijual",
};

export const METADATA_STATUSES: Record<MetadataStatus, string> = { complete: "Lengkap", partial: "Belum lengkap", unverified: "Belum diperiksa" };

export const PRICE_QUALITIES: Record<PriceQuality, string> = { valid: "Terkini", warning: "Perlu dicek", stale: "Kedaluwarsa", unavailable: "Belum ada harga pasar" };

/** `change` follows what is watched: "Harga turun sampai target". `limit` follows the target: "Rp 9.000 atau kurang". */
export const TARGET_DIRECTIONS: Record<TargetDirection, { change: string; limit: string }> = {
  below: { change: "turun sampai target", limit: "atau kurang" },
  above: { change: "naik sampai target", limit: "atau lebih" },
};

export const LIQUIDITY_ACCESS: Record<LiquidityTerms["access"], string> = {
  daily: "Setiap hari bursa",
  periodic: "Hanya pada periode tertentu",
  at_maturity: "Hanya saat jatuh tempo",
};

export const COUPON_SCHEDULES: Record<NonNullable<InstrumentFacts["couponsPerYear"]>, string> = {
  1: "Setahun sekali",
  2: "Setiap 6 bulan",
  4: "Setiap 3 bulan",
  12: "Setiap bulan",
};

export const FACT_LABELS: Record<InstrumentFact, string> = {
  minimumOrder: "minimum pembelian",
  lotSize: "kelipatan unit",
  fees: "biaya",
  riskLevel: "tingkat risiko",
  horizonMonthsMinimum: "jangka waktu",
  liquidity: "likuiditas",
  category: "kategori",
  benchmark: "tolok ukur",
  couponRate: "kupon",
  couponsPerYear: "jadwal kupon",
  faceValue: "pokok per unit",
  maturityDate: "jatuh tempo",
  rating: "rating",
};

/** Made when it is first needed: it takes a phone 50 ms, and the Dashboard loads this file too. */
let listFormat: Intl.ListFormat | undefined;
export const listNames = (names: readonly string[]) => (listFormat ??= new Intl.ListFormat("id-ID")).format(names);
/** "Kurang biaya, likuiditas, dan kategori", or null when nothing is missing. */
export const describeMissing = (missing: readonly InstrumentFact[]) => missing.length === 0 ? null : `Kurang ${listNames(missing.map((fact) => FACT_LABELS[fact]))}`;

/** "1 tahun", "18 bulan". */
export const describeMonths = (months: number) => months > 0 && months % 12 === 0 ? `${months / 12} tahun` : `${months} bulan`;

export const describeHorizon = (months: number) => months === 0 ? "Tidak ada" : describeMonths(months);
export const describeSettlement = ({ settlementDays }: LiquidityTerms) => settlementDays === 0 ? "Hari yang sama" : `${settlementDays} hari kerja`;
export const describeLockUp = ({ lockUpMonths }: LiquidityTerms) => lockUpMonths === 0 ? "Tidak ada masa tunggu" : describeMonths(lockUpMonths);

/** "0,15%, paling sedikit Rp 5.000". */
export function describeFee({ percent, fixed, minimum }: FeeSchedule["buy"]): string {
  if ([percent, fixed, minimum].every((part) => signOf(part) === 0)) return "Gratis";
  const parts = [signOf(percent) === 0 && signOf(fixed) > 0 ? null : formatPercent(percent), signOf(fixed) > 0 ? formatMoney(fixed) : null].filter(Boolean).join(" + ");
  return signOf(minimum) > 0 ? `${parts}, paling sedikit ${formatMoney(minimum)}` : parts;
}

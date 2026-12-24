import type { ProcessCheck, TradeOutcome } from "@iuno/contracts";
import { daysBetween, REVIEW_RULES, type ProcessFinding } from "@iuno/domain/reviews";

import { moneyFromMinor } from "../portfolio/amounts.js";
import { describeDay, describePrice } from "../wording.js";

const monthFormat = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const describeMonth = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));
const describeMoney = (minor: bigint) => describePrice(moneyFromMinor(minor));

function describe(finding: ProcessFinding, nameOf: (instrumentId: string) => string): string {
  switch (finding.check) {
    case "budget":
      if (!("month" in finding)) return finding.result === "unknown"
        ? "Budget investasimu belum tercatat waktu itu, jadi bagian ini tidak dinilai."
        : "Tidak ada pembelian yang perlu dibandingkan dengan budget.";
      if (finding.newMoneyMinor <= 0n) return `Pembelian di ${describeMonth(finding.month)} tidak memakai uang baru.`;
      return `Uang baru di ${describeMonth(finding.month)} ${describeMoney(finding.newMoneyMinor)}, sedangkan budgetmu waktu itu ${describeMoney(finding.budgetMinor)}.`;
    case "risk":
      if (!("instrumentId" in finding)) return finding.result === "unknown"
        ? "Tingkat risiko instrumen atau batas risikomu waktu itu belum tercatat, jadi bagian ini tidak dinilai."
        : "Tidak ada pembelian yang perlu dibandingkan dengan batas risiko.";
      return `Tingkat risiko ${nameOf(finding.instrumentId)} ${finding.riskLevel}, sedangkan batasmu waktu itu ${finding.riskLimit}.`;
    case "thesis":
      if (!("writtenOn" in finding)) return "Tidak ada jual beli, jadi tidak ada alasan yang perlu dicatat lebih dulu.";
      if (finding.writtenOn === null) return "Belum ada alasan yang tercatat untuk keputusan ini.";
      if (finding.daysLate === 0) return `Alasannya sudah tercatat pada ${describeDay(finding.writtenOn)}.`;
      return `Alasannya baru tercatat ${finding.daysLate} hari setelah transaksinya, pada ${describeDay(finding.writtenOn)}.${finding.result === "met" ? "" : ` Setelah lebih dari ${REVIEW_RULES.reasonWithinDays} hari, alasan mudah terpengaruh hasilnya.`}`;
    case "pause":
      if ("wasLifted" in finding) return finding.wasLifted ? "Jedanya sudah dicabut sebelum rekomendasinya kamu terima." : "Tidak ada jeda pertimbangan untuk keputusan ini.";
      return finding.result === "met" ? "Kamu menunggu sampai jeda pertimbangannya selesai." : "Rekomendasinya diterima sebelum jeda pertimbangan selesai.";
    case "triggers":
      if (finding.result === "unknown") return "Jawab saat mengisi tinjauan: apakah kamu sudah memeriksa hal yang bisa membatalkan alasanmu?";
      return finding.result === "met" ? "Kamu sudah memeriksa hal yang bisa membatalkan alasanmu." : "Hal yang bisa membatalkan alasanmu belum kamu periksa.";
  }
}

/** Sentences about the decision; none of them mentions what it returned. */
export const toProcessCheck = (finding: ProcessFinding, nameOf: (instrumentId: string) => string): ProcessCheck =>
  ({ check: finding.check, result: finding.result, text: describe(finding, nameOf) });

const MEASURED: Record<TradeOutcome["side"], string> = {
  buy: "Perubahan harga sejak pembelian, belum termasuk pendapatan, biaya, dan pajak.",
  sell: "Hasil penjualan setelah biaya dan pajak, dibandingkan dengan modal unit yang dijual.",
};

/** How to read a return without taking it for a judgement. */
export function describeOutcome({ side, from, to, isShortPeriod }: Pick<TradeOutcome, "side" | "from" | "to" | "isShortPeriod">): string {
  if (to === null) return side === "buy" ? "Belum ada harga setelah pembelian ini, jadi perubahannya belum bisa dihitung." : "Modal unit yang dijual tidak tercatat, jadi hasilnya tidak bisa dihitung.";
  return `${MEASURED[side]} ${isShortPeriod
    ? `Periodenya baru ${daysBetween(from, to)} hari, jadi angka ini lebih menunjukkan naik turunnya harga daripada baik buruknya keputusan.`
    : "Angka ini tidak ikut dihitung dalam nilai proses."}`;
}

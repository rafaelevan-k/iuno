import type { FinancialBaseline } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS, evaluateCashBufferGate, type CashGateResult } from "@iuno/domain/gates";
import type { TermId } from "@iuno/domain/glossary";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import Link from "next/link";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { Term } from "@/components/term";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/format";
import { useSettings } from "@/lib/queries/settings";
import { cn } from "@/lib/utils";

const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
const fromMinor = (value: bigint) => formatDecimal(value, MONEY_FRACTION_DIGITS);
const rupiah = (minor: bigint) => formatMoney(fromMinor(minor)) ?? "";

type Amounts = { amount: string; confirmedFreeCash: string; committedPurchases: string };

/** The same rule as the API uses, so the outcome is no surprise. `null` while an amount is missing. */
function evaluate({ amount, confirmedFreeCash, committedPurchases }: Amounts, baseline: FinancialBaseline, cashBuffer: string | undefined): CashGateResult | null {
  if (amount === "" || confirmedFreeCash === "" || cashBuffer === undefined) return null;
  return evaluateCashBufferGate({
    periodBudgetMinor: toMinor(amount),
    confirmedFreeCashMinor: toMinor(confirmedFreeCash),
    upcomingNeedMinor: toMinor(baseline.liquidityNeed),
    committedPurchasesMinor: toMinor(committedPurchases || "0"),
    requiredCashBufferMinor: toMinor(cashBuffer),
    monthlyExpensesMinor: toMinor(baseline.monthlyExpenses),
    emergencyFundCurrentMinor: toMinor(baseline.emergencyFundCurrent),
    emergencyFundTargetMinor: toMinor(baseline.emergencyFundTarget),
  });
}

/** What the outcome will be limited to, before anything is judged. */
function describe({ reasons, availableCashMinor, missingCashMinor, emergencyFundCurrentMinor, emergencyFundFloorMinor, emergencyFundGapMinor }: CashGateResult): string[] {
  const has = `Dana daruratmu ${rupiah(emergencyFundCurrentMinor)}`;
  return [
    ...(availableCashMinor > BigInt(0) ? []
      : [missingCashMinor > BigInt(0) ? `Belum ada yang bisa diinvestasikan. Masih kurang ${rupiah(missingCashMinor)} untuk menutup semua potongannya.` : "Belum ada yang bisa diinvestasikan dari uang ini."]),
    ...(reasons.includes("emergency_fund_below_floor")
      ? [`${has}, di bawah batas paling sedikit ${rupiah(emergencyFundFloorMinor)} atau ${DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS} bulan pengeluaran. Sampai batas itu tercapai, Iuno menyarankan mengisi dana darurat dulu, bukan membeli.`]
      : emergencyFundGapMinor > BigInt(0)
        ? [`${has}, masih kurang ${rupiah(emergencyFundGapMinor)} dari target. Sampai penuh, hanya reksa dana pasar uang yang bisa disarankan.`]
        : []),
  ];
}

function Row({ term, explains, note, minus = false, className, value }: { term: string; explains?: TermId; note?: string | undefined; minus?: boolean; className?: string; value: string | null }) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 text-sm", className)}>
      <dt className="text-muted-foreground">{explains ? <Term id={explains}>{term}</Term> : term}</dt>
      <dd className="m-0 text-right font-strong">{minus && value !== null && <span aria-hidden="true">− </span>}{minus && value !== null && <span className="sr-only">Dikurangi </span>}<Money value={value} /></dd>
      {note && <dd className="col-span-full m-0 text-xs leading-relaxed text-muted-foreground">{note}</dd>}
    </div>
  );
}

/** How much of the money can be invested, worked out while the amounts are being typed. */
export function InvestableCash({ amounts, baseline, financesPage, className }: { amounts: Amounts; baseline: FinancialBaseline; financesPage: string; className?: string }) {
  const settings = useSettings();
  const { amount, confirmedFreeCash, committedPurchases } = amounts;
  const result = evaluate(amounts, baseline, settings.data?.cashBuffer);
  const need = toMinor(baseline.liquidityNeed);
  const freeMinor = confirmedFreeCash === "" ? null : toMinor(confirmedFreeCash);
  const usableMinor = freeMinor === null ? null : freeMinor > need ? freeMinor - need : BigInt(0);
  const isAboveBudget = amount !== "" && toMinor(amount) > toMinor(baseline.investableBudget);
  const notices = result === null ? [] : describe(result);

  return (
    <section aria-labelledby="investable-heading" className={cn("grid content-start gap-5 rounded-xl bg-card p-5 shadow-lit sm:p-6", className)}>
      <h2 id="investable-heading" className="m-0 text-section font-strong tracking-title">Dana yang bisa diinvestasikan</h2>
      <dl className="m-0 grid gap-3">
        <Row term="Nominal yang diminta" value={amount || null} />
        <Row term="Kas bebas" explains="free-cash" value={usableMinor === null ? null : fromMinor(usableMinor)} note={need > BigInt(0) ? `Sudah dikurangi kebutuhan likuiditas ${rupiah(need)} dari kondisi keuanganmu` : undefined} />
        <Row className="border-t border-border pt-3" term="Yang lebih kecil dari keduanya" value={amount === "" || usableMinor === null ? null : fromMinor(toMinor(amount) < usableMinor ? toMinor(amount) : usableMinor)} />
        <Row minus term="Pembelian lain" value={committedPurchases || "0"} />
        <Row minus term="Cadangan kas" explains="cash-buffer" value={settings.data?.cashBuffer ?? null} note="Batas dari pengaturanmu" />
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border pt-4">
          <dt className="text-sm font-strong">Bisa diinvestasikan</dt>
          <dd className="m-0 text-[clamp(1.75rem,1.4rem+1.2vw,2.25rem)] leading-tight font-semibold tracking-hero text-moonlight"><Money value={result && fromMinor(result.availableCashMinor)} /></dd>
        </div>
      </dl>

      {settings.data === undefined && settings.error !== null && (
        <div role="alert" className="grid justify-items-start gap-2 text-sm leading-relaxed">
          <p className="m-0">Cadangan kasmu belum dapat dimuat, jadi hasilnya belum bisa dihitung di sini. Permintaanmu tetap bisa dikirim. {describeApiError(settings.error)}</p>
          <Button variant="secondary" disabled={settings.isFetching} onClick={() => void settings.refetch()}>{settings.isFetching ? "Memuat…" : "Coba lagi"}</Button>
        </div>
      )}
      {/* Always there, so a screen reader notices when something appears in it. */}
      <div role="status" className="grid gap-3 empty:hidden">
        {[...notices, ...(isAboveBudget ? [`Nominal ini di atas budget investasi bulananmu, ${formatMoney(baseline.investableBudget)}. Pastikan memang sengaja.`] : [])].map((notice) => (
          <p key={notice} className="m-0 flex items-start gap-3 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">
            <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" /><span>{notice}</span>
          </p>
        ))}
      </div>
      <Link href={financesPage} className="inline-flex min-h-touch items-center justify-self-start text-sm text-iuno-blue-soft underline underline-offset-4">Perbarui kondisi keuangan</Link>
    </section>
  );
}

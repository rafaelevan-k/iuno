import type { ScenarioCashFlowSide, ScenarioEligibilitySide, ScenarioResult } from "@iuno/contracts";
import { DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS } from "@iuno/domain/gates";
import Link from "next/link";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { formatMoney, formatNumber, formatPercent, NO_VALUE, signOf } from "@/lib/format";
import { BeforeAfter, type Comparison } from "./before-after";

const card = "grid min-w-0 gap-4 rounded-xl border border-border bg-panel p-4 xs:p-5";
const heading = "m-0 font-display text-2xl font-normal tracking-title";

const Warning = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning" /><span>{children}</span></p>
);

function describeEmptyFund({ emptyAfterMonths, unpaidAmount }: ScenarioCashFlowSide) {
  if (emptyAfterMonths === null) return null;
  const when = emptyAfterMonths === 0 ? "sebelum bulan pertama selesai" : `setelah ${emptyAfterMonths} bulan`;
  return `Dana daruratmu habis ${when}, dan pengeluaran ${formatMoney(unpaidAmount)} belum tertutup.`;
}

const months = (value: string | null) => value === null ? NO_VALUE : `${formatNumber(value)} bulan`;

function EmergencyFund({ cashFlow: { before, after, emergencyFundTarget, monthlyExpenses }, incomeDropMonths }: { cashFlow: NonNullable<ScenarioResult["cashFlow"]>; /** Null while no income is lost. */ incomeDropMonths: number | null }) {
  const during = incomeDropMonths === null ? null : `Selama ${incomeDropMonths} bulan itu`;
  const empty = describeEmptyFund(after);
  const rows: (Comparison | false)[] = [
    { label: "Pemasukan per bulan", note: during, before: <Money value={before.monthlyIncome} />, after: <Money value={after.monthlyIncome} /> },
    { label: "Investasi per bulan", note: during, before: <Money value={before.monthlyContribution} />, after: <Money value={after.monthlyContribution} /> },
    signOf(after.monthlyShortage) > 0 && { label: "Diambil dari dana darurat per bulan", before: <Money value={before.monthlyShortage} />, after: <Money value={after.monthlyShortage} /> },
    { label: "Dana darurat", note: `${incomeDropMonths === null ? "" : "Setelah pemasukan pulih. "}Targetmu ${formatMoney(emergencyFundTarget)}`, before: <Money value={before.emergencyFund} />, after: <Money value={after.emergencyFund} /> },
    { label: "Cukup untuk pengeluaran selama", note: `Dengan pengeluaran ${formatMoney(monthlyExpenses)} per bulan`, before: months(before.emergencyFundMonths), after: months(after.emergencyFundMonths) },
  ];
  return (
    <section aria-labelledby="scenario-emergency" className="grid min-w-0 gap-4">
      <h2 id="scenario-emergency" className={heading}>Dana darurat</h2>
      <div className={card}>
        {empty && <Warning>{empty}</Warning>}
        <BeforeAfter label="Dampak ke dana darurat" rows={rows.filter((row) => row !== false)} />
      </div>
    </section>
  );
}

const ALLOWED: Record<ScenarioEligibilitySide["allows"], string> = { everything: "Semua kelas aset", money_market: "Hanya reksa dana pasar uang", nothing: "Belum ada" };
const REASONS: Record<ScenarioEligibilitySide["reasons"][number], string> = {
  emergency_fund_below_floor: `Dana daruratmu di bawah ${DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS} bulan pengeluaran, jadi Iuno akan menyarankan mengisinya dulu.`,
  emergency_fund_below_target: "Dana daruratmu belum mencapai target, jadi yang bisa disarankan hanya reksa dana pasar uang.",
  no_investable_cash: "Tidak ada budget investasi yang tersisa setelah cadangan kasmu.",
};

function Eligibility({ eligibility: { before, after } }: { eligibility: NonNullable<ScenarioResult["eligibility"]> }) {
  return (
    <div className={card}>
      {after.reasons.map((reason) => <Warning key={reason}>{REASONS[reason]}{before.reasons.includes(reason) && " Ini sudah berlaku sekarang."}</Warning>)}
      <BeforeAfter label="Dampak ke kelayakan" rows={[
        { label: "Bisa diinvestasikan", note: "Dari budget satu bulan", before: <Money value={before.investableCash} />, after: <Money value={after.investableCash} /> },
        { label: "Yang boleh disarankan", note: "Batas lain, seperti profil risikomu, tetap berlaku", before: ALLOWED[before.allows], after: ALLOWED[after.allows] },
      ]} />
    </div>
  );
}

/** Classes whose share of the portfolio is above the limit of the user. */
function Limits({ allocation }: { allocation: ScenarioResult["portfolio"]["allocation"] }) {
  const above = allocation.filter(({ after }) => after.isAboveLimit);
  if (above.length === 0) return null;
  return (
    <div className={card}>
      {above.map(({ assetClass, limitPercent, before, after }) => (
        <Warning key={assetClass}>Porsi {ASSET_CLASS_LABELS[assetClass].toLowerCase()} menjadi {formatPercent(after.percent)}, melebihi batasmu {formatPercent(limitPercent)}.{before.isAboveLimit && ` Sekarang ${formatPercent(before.percent)}, juga sudah melebihi.`}</Warning>
      ))}
    </div>
  );
}

export function ScenarioFinances({ result: { cashFlow, eligibility, portfolio, parameters } }: { result: ScenarioResult }) {
  const isAboveLimit = portfolio.allocation.some(({ after }) => after.isAboveLimit);
  return (
    <>
      {cashFlow && <EmergencyFund cashFlow={cashFlow} incomeDropMonths={signOf(parameters.incomeDropPercent) > 0 ? parameters.incomeDropMonths : null} />}
      {(eligibility !== null || isAboveLimit) && (
        <section aria-labelledby="scenario-eligibility" className="grid min-w-0 gap-4">
          <h2 id="scenario-eligibility" className={heading}>Kelayakan membeli</h2>
          <Limits allocation={portfolio.allocation} />
          {eligibility && <Eligibility eligibility={eligibility} />}
        </section>
      )}
      {cashFlow === null && (
        <section aria-labelledby="scenario-finances" className={card}>
          <h2 id="scenario-finances" className={heading}>Dana darurat dan kelayakan</h2>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">Kondisi keuanganmu belum diisi, jadi dampaknya ke dana darurat, kontribusi, dan kelayakan membeli belum bisa dihitung. <Link href="/settings/finances" className="text-iuno-blue-soft underline underline-offset-4">Isi kondisi keuangan</Link></p>
        </section>
      )}
    </>
  );
}

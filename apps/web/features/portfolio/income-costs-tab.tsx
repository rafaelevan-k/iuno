import type { IncomeAndCosts, PortfolioSummary } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { Figure } from "@/components/data/figure";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Money } from "@/components/data/values";
import { EmptyState } from "@/components/states/page-states";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { signOf } from "@/lib/format";

const KINDS = { dividends: "Dividen", coupons: "Kupon", fees: "Biaya", taxes: "Pajak" } as const satisfies Record<keyof IncomeAndCosts, string>;
const kinds = Object.keys(KINDS) as (keyof IncomeAndCosts)[];
const minor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);

/** What was recorded without an instrument, so the table adds up to the totals. */
function withoutInstrument({ byInstrument, ...totals }: PortfolioSummary["incomeAndCosts"]) {
  const rest = (kind: keyof IncomeAndCosts) => byInstrument.reduce((left, amounts) => left - minor(amounts[kind]), minor(totals[kind]));
  return Object.fromEntries(kinds.map((kind) => [kind, formatDecimal(rest(kind), MONEY_FRACTION_DIGITS)])) as IncomeAndCosts;
}

function AmountRow({ name, detail, amounts }: { name: string; detail?: string; amounts: IncomeAndCosts }) {
  return (
    <StackedRow>
      <StackedRowHeader>
        <span className="block text-base font-strong wrap-anywhere xl:text-sm">{name}</span>
        {detail && <span className="mt-1 block text-xs text-muted-foreground">{detail}</span>}
      </StackedRowHeader>
      {kinds.map((kind) => <StackedCell key={kind} label={KINDS[kind]}><Money value={amounts[kind]} /></StackedCell>)}
    </StackedRow>
  );
}

export function IncomeCostsTab({ incomeAndCosts }: { incomeAndCosts: PortfolioSummary["incomeAndCosts"] }) {
  const isEmpty = (amounts: IncomeAndCosts) => kinds.every((kind) => signOf(amounts[kind]) === 0);
  const rest = withoutInstrument(incomeAndCosts);
  return (
    <section aria-labelledby="income-heading" className="grid gap-5">
      <div className="grid gap-1">
        <h2 id="income-heading" className="m-0 font-display text-2xl font-normal tracking-title">Pendapatan dan biaya</h2>
        <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">Sejak transaksi pertama. Dividen dan kupon dihitung sebelum biaya dan pajak. Biaya dan pajak jual beli sudah ikut di modal dan laba/rugi, jadi jangan dikurangkan lagi.</p>
      </div>
      {isEmpty(incomeAndCosts)
        ? <EmptyState icon="journal" title="Belum ada pendapatan atau biaya" description="Dividen, kupon, biaya, dan pajak dari transaksimu akan terkumpul di sini." className="rounded-xl border border-border" />
        : <>
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-5 rounded-xl border border-border bg-panel p-5 sm:grid-cols-4 sm:p-6">
            {kinds.map((kind) => <Figure key={kind} term={`Total ${KINDS[kind].toLowerCase()}`}><Money value={incomeAndCosts[kind]} /></Figure>)}
          </dl>
          <StackedTable label="Pendapatan dan biaya per instrumen" columns={["Instrumen", ...kinds.map((kind) => KINDS[kind])]}>
            {incomeAndCosts.byInstrument.map(({ instrument, ...amounts }) => <AmountRow key={instrument.id} name={instrument.name} detail={ASSET_CLASS_LABELS[instrument.assetClass]} amounts={amounts} />)}
            {!isEmpty(rest) && <AmountRow name="Tanpa instrumen" amounts={rest} />}
          </StackedTable>
        </>}
    </section>
  );
}

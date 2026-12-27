import { type AssetClass, AssetClassSchema, type IncomeAndCosts, type PortfolioHolding, type PortfolioSummary } from "@iuno/contracts";
import { useState } from "react";
import { StackedCell, StackedRow, StackedRowHeader, StackedTable } from "@/components/data/stacked-table";
import { Money, Percent, Quantity } from "@/components/data/values";
import { InstrumentMark } from "@/components/data/instrument-mark";
import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/states/page-states";
import { Drawer, DrawerTrigger } from "@/components/ui/drawer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ASSET_CLASS_LABELS, describeInstrument } from "@/lib/asset-classes";
import { AllocationComparison } from "./allocation-comparison";
import { HoldingDrawer } from "./holding-drawer";
import { HOLDING_ORDERS, type HoldingOrder, priceNote } from "./holdings";
import { useScrollToHash } from "./use-scroll-to-hash";

const COLUMNS = ["Instrumen", "Unit dan harga", "Nilai", "Laba/rugi", "Porsi"];
const ALL = "all";
/** The API leaves out instruments without any. */
const NONE: IncomeAndCosts = { dividends: "0", coupons: "0", fees: "0", taxes: "0" };

function HoldingRow({ holding, incomeAndCosts }: { holding: PortfolioHolding; incomeAndCosts: IncomeAndCosts }) {
  const { instrument } = holding;
  return (
    <StackedRow id={`instrument-${instrument.id}`} interactive>
      <StackedRowHeader>
        <Drawer>
          {/* The whole row opens the panel, so the button itself needs no minimum height (`data-slot`). */}
          <DrawerTrigger data-slot="holding-trigger" className="flex w-full cursor-pointer items-center gap-3 rounded-xs bg-transparent p-0 text-left text-foreground after:absolute after:inset-0">
            <InstrumentMark instrument={instrument} />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-base font-strong wrap-anywhere xl:text-sm"><span className="sr-only">Rincian</span> {instrument.name}</span>
              <span className="text-xs text-muted-foreground"><span className="sr-only">, </span>{describeInstrument(instrument)}</span>
            </span>
            <Icon name="chevron" className="size-4 shrink-0 text-muted-foreground xl:hidden" />
          </DrawerTrigger>
          <HoldingDrawer holding={holding} incomeAndCosts={incomeAndCosts} />
        </Drawer>
      </StackedRowHeader>
      <StackedCell label="Unit dan harga" className="col-span-full">
        <Quantity value={holding.quantity} />
        <span className="mt-1 block text-xs text-muted-foreground">× <Money value={holding.latestUnitPrice} fractionDigits={8} />, {priceNote(holding)}</span>
      </StackedCell>
      <StackedCell label="Nilai"><Money value={holding.currentValue} className="font-strong" /></StackedCell>
      <StackedCell label="Laba/rugi"><Money signed value={holding.unrealizedPnl} /></StackedCell>
      <StackedCell label="Porsi"><Percent value={holding.allocationPercent} /></StackedCell>
    </StackedRow>
  );
}

export function HoldingsTab({ summary }: { summary: PortfolioSummary }) {
  const { holdings, incomeAndCosts } = summary;
  const [order, setOrder] = useState<HoldingOrder>("value-desc");
  const [chosen, setChosen] = useState<AssetClass | typeof ALL>(ALL);
  useScrollToHash(true);

  const classes = AssetClassSchema.options.filter((assetClass) => holdings.some(({ instrument }) => instrument.assetClass === assetClass));
  // The last holding of the chosen class may have been sold.
  const assetClass = chosen === ALL || classes.includes(chosen) ? chosen : ALL;
  const shown = holdings
    .filter(({ instrument }) => assetClass === ALL || instrument.assetClass === assetClass)
    .sort(HOLDING_ORDERS[order].compare);

  return (
    <div className="grid gap-14">
      <section aria-labelledby="holdings-heading" className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="holdings-heading" className="sr-only">Kepemilikan aktif</h2>
          <p role="status" className="m-0 text-sm text-muted-foreground">{shown.length === holdings.length ? holdings.length : `${shown.length} dari ${holdings.length}`} instrumen</p>
          {holdings.length > 1 && (
            <div className="grid w-full gap-3 sm:flex sm:w-auto">
              {classes.length > 1 && (
                <Select value={assetClass} onValueChange={(value) => setChosen(value as typeof chosen)}>
                  <SelectTrigger aria-label="Kelas aset" className="sm:w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Semua kelas aset</SelectItem>
                    {classes.map((option) => <SelectItem key={option} value={option}>{ASSET_CLASS_LABELS[option]}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <Select value={order} onValueChange={(value) => setOrder(value as HoldingOrder)}>
                <SelectTrigger aria-label="Urutkan" className="sm:w-48"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(HOLDING_ORDERS).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
        {holdings.length === 0
          ? <EmptyState title="Belum ada kepemilikan" description="Catat pembelian pertama untuk melihatnya di sini. Setoran kas tetap terhitung di kas tercatat." className="rounded-xl bg-card shadow-lit" />
          : (
            <StackedTable label="Kepemilikan aktif" columns={COLUMNS}>
              {shown.map((holding) => <HoldingRow key={holding.instrument.id} holding={holding} incomeAndCosts={incomeAndCosts.byInstrument.find(({ instrument }) => instrument.id === holding.instrument.id) ?? NONE} />)}
            </StackedTable>
          )}
      </section>
      <AllocationComparison summary={summary} />
    </div>
  );
}

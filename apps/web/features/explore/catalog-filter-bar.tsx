import { useId, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/ui/choice";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { SelectItem } from "@/components/ui/select";
import { INSTRUMENT_CLASS_LABELS } from "@/lib/asset-classes";
import { formatMoney } from "@/lib/format";
import { useMediaQuery } from "@/lib/use-media-query";
import { useTypedFilter } from "@/lib/use-typed-filter";
import { cn } from "@/lib/utils";
import { countCatalogFilters, hasLimit, NO_CATALOG_FILTERS, type CatalogFilters } from "./catalog-filters";
import { describeMonths, INSTRUMENT_STATUSES, METADATA_STATUSES, PRICE_QUALITIES } from "./labels";

const ANY = "any";
const SORTS: Record<CatalogFilters["sort"], string> = { name: "Nama A–Z", minimumPurchase: "Minimum terkecil", riskLevel: "Risiko terendah" };
const STATUSES: Record<CatalogFilters["status"], string> = { ...INSTRUMENT_STATUSES, all: "Semua" };
const MONTHS = [3, 6, 12, 24, 36, 60, 120];
const RISK_LEVELS = [1, 2, 3, 4, 5, 6];

type FilterProps = {
  filters: CatalogFilters;
  onChange: (changes: Partial<CatalogFilters>) => void;
  /** What can be invested per month; undefined while unknown. */
  monthlyBudget: string | undefined;
};

/** The options of a record of labels, or of numbers with their own wording. */
const items = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>);
/** A limit from a link does not have to be one of ours. */
const numbers = (known: number[], chosen: string | undefined, describe: (value: number) => string) =>
  [...new Set([...known, ...(chosen === undefined ? [] : [Number(chosen)])])].sort((a, b) => a - b).map((value) => <SelectItem key={value} value={String(value)}>{describe(value)}</SelectItem>);

function FilterFields({ filters, onChange, monthlyBudget }: FilterProps) {
  const maximumId = useId();
  const maximum = useTypedFilter(filters.maxMinimumPurchase, (maxMinimumPurchase) => onChange({ maxMinimumPurchase }));
  const choose = <Name extends keyof CatalogFilters>(name: Name) => (value: string) => onChange({ [name]: value === ANY ? undefined : value } as Partial<CatalogFilters>);
  return (
    <>
      <Choice label="Kelas aset" value={filters.assetClass ?? ANY} onChange={choose("assetClass")}><SelectItem value={ANY}>Semua kelas aset</SelectItem>{items(INSTRUMENT_CLASS_LABELS)}</Choice>
      <div className="grid min-w-0 content-start gap-1.5">
        <label htmlFor={maximumId} className="text-xs text-muted-foreground">Minimum pembelian paling banyak</label>
        <MoneyInput id={maximumId} placeholder="Tanpa batas" value={maximum.text} onChange={maximum.setText} />
        {monthlyBudget !== undefined && filters.maxMinimumPurchase !== monthlyBudget && <Button variant="link" className="justify-self-start text-xs" onClick={() => { maximum.setText(monthlyBudget); onChange({ maxMinimumPurchase: monthlyBudget }); }}>Pakai budget bulanan, {formatMoney(monthlyBudget)}</Button>}
      </div>
      <Choice label="Tingkat risiko" value={filters.maxRiskLevel ?? ANY} onChange={choose("maxRiskLevel")}><SelectItem value={ANY}>Semua tingkat</SelectItem>{numbers(RISK_LEVELS, filters.maxRiskLevel, (level) => `Paling tinggi ${level} dari 7`)}</Choice>
      <Choice label="Cocok untuk jangka waktu" value={filters.horizonMonths ?? ANY} onChange={choose("horizonMonths")}><SelectItem value={ANY}>Semua jangka waktu</SelectItem>{numbers(MONTHS, filters.horizonMonths, describeMonths)}</Choice>
      <Choice label="Harga" value={filters.priceQuality ?? ANY} onChange={choose("priceQuality")}><SelectItem value={ANY}>Semua harga</SelectItem>{items(PRICE_QUALITIES)}</Choice>
      <Choice label="Kelengkapan data" value={filters.metadata ?? ANY} onChange={choose("metadata")}><SelectItem value={ANY}>Semua</SelectItem>{items(METADATA_STATUSES)}</Choice>
      <Choice label="Status" value={filters.status} onChange={choose("status")}>{items(STATUSES)}</Choice>
      <Choice label="Urutkan" value={filters.sort} onChange={choose("sort")}>{items(SORTS)}</Choice>
      {hasLimit(filters) && <p className="col-span-full m-0 text-xs leading-relaxed text-muted-foreground">Instrumen yang nilainya belum diketahui tidak ikut tampil saat minimum, risiko, atau jangka waktu dibatasi.</p>}
    </>
  );
}

/** Next to the list on a wide screen; on a phone they open over it. */
export function CatalogFilterBar(props: FilterProps) {
  const { filters, onChange } = props;
  const wide = useMediaQuery("(min-width: 720px)");
  const count = countCatalogFilters(filters);
  // Without the search field, which is always in view.
  const hidden = count - (filters.search === undefined ? 0 : 1);
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? (wide && hidden > 0);
  const search = useTypedFilter(filters.search, (text) => onChange({ search: text }));
  const panel = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const clear = () => { search.setText(""); onChange({ ...NO_CATALOG_FILTERS, sort: filters.sort }); };
  return (
    <form role="search" aria-label="Saring instrumen" className="grid gap-4" onSubmit={(event) => { event.preventDefault(); search.applyNow(); }}>
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-0 flex-1 basis-52">
          <Icon name="search" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" />
          <Input type="search" aria-label="Cari instrumen" placeholder="Cari nama, kode, atau penerbit" maxLength={100} value={search.text} onChange={(event) => search.setText(event.target.value)} className="pl-9" />
        </div>
        <Button ref={toggle} variant="secondary" {...(wide ? { "aria-expanded": shown, "aria-controls": panel } : { "aria-haspopup": "dialog" })} onClick={() => setOpen(!shown)}>
          <Icon name="chevron" className={cn("transition-transform", wide && shown && "rotate-90")} />Filter{hidden > 0 && ` (${hidden})`}
        </Button>
        {count > 0 && <Button variant="ghost" onClick={clear}>Hapus filter</Button>}
      </div>
      {wide
        ? <div id={panel} hidden={!shown} className={cn("grid gap-4 rounded-xl border border-border bg-panel p-4 md:grid-cols-2 xl:grid-cols-4", !shown && "hidden")}><FilterFields {...props} /></div>
        : (
          <Drawer open={shown} onOpenChange={setOpen}>
            <DrawerContent side="bottom" onCloseAutoFocus={(event) => { event.preventDefault(); toggle.current?.focus(); }}>
              <DrawerHeader><DrawerTitle>Filter</DrawerTitle><DrawerDescription>Daftarnya langsung menyesuaikan.</DrawerDescription></DrawerHeader>
              <div className="grid gap-4"><FilterFields {...props} /></div>
              <DrawerFooter>
                {hidden > 0 && <Button variant="ghost" onClick={clear}>Hapus filter</Button>}
                <DrawerClose asChild><Button>Lihat hasil</Button></DrawerClose>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>
        )}
    </form>
  );
}

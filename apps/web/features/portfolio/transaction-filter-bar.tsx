import type { PortfolioInstrument, PortfolioTransactionType } from "@iuno/contracts";
import { useEffect, useId, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useGoals } from "@/lib/queries/goals";
import { cn } from "@/lib/utils";
import { countFilters, NO_FILTERS, type TransactionFilters } from "./transaction-filters";
import { TYPE_GROUPS, TYPE_LABELS } from "./transaction-types";

const ANY = "any";
/** Long enough to finish a word. */
const TYPING_PAUSE_MS = 350;

const STATUSES: Record<TransactionFilters["status"], string> = { active: "Yang dihitung", voided: "Yang dibatalkan", all: "Semua" };

type FilterBarProps = {
  filters: TransactionFilters;
  instruments: readonly PortfolioInstrument[] | undefined;
  onChange: (changes: Partial<TransactionFilters>) => void;
};

function Choice({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={id} className="text-xs text-muted-foreground">{label}</label>
      <Select value={value} onValueChange={onChange}><SelectTrigger id={id}><SelectValue /></SelectTrigger><SelectContent>{children}</SelectContent></Select>
    </div>
  );
}

function Day({ label, value, min, max, onChange }: { label: string; value: string | undefined; min?: string | undefined; max?: string | undefined; onChange: (value: string | undefined) => void }) {
  const id = useId();
  return <div className="grid min-w-0 gap-1.5"><label htmlFor={id} className="text-xs text-muted-foreground">{label}</label><Input id={id} type="date" value={value ?? ""} min={min} max={max} onChange={(event) => onChange(event.target.value || undefined)} /></div>;
}

export function TransactionFilterBar({ filters, instruments, onChange }: FilterBarProps) {
  const goals = useGoals().data;
  const count = countFilters(filters);
  // Without the search field, which is always in view.
  const hidden = count - (filters.search === undefined ? 0 : 1);
  const [open, setOpen] = useState(hidden > 0);
  const [text, setText] = useState(filters.search ?? "");
  const [applied, setApplied] = useState(filters.search);
  const panel = useId();
  // The address can change in another way, such as "Hapus filter".
  if (applied !== filters.search) {
    setApplied(filters.search);
    if ((filters.search ?? "") !== text.trim()) setText(filters.search ?? "");
  }
  const wanted = text.trim() || undefined;
  useEffect(() => {
    if (wanted === filters.search) return;
    const timer = setTimeout(() => onChange({ search: wanted }), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [wanted, filters.search, onChange]);

  const known = (id: string | undefined, items: readonly { id: string }[] | undefined) => id === undefined || items?.some((item) => item.id === id);
  return (
    <form role="search" aria-label="Saring transaksi" className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (wanted !== filters.search) onChange({ search: wanted }); }}>
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-0 flex-1 basis-52">
          <Icon name="search" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" />
          <Input type="search" aria-label="Cari di catatan transaksi" placeholder="Cari di catatan" maxLength={100} value={text} onChange={(event) => setText(event.target.value)} className="pl-9" />
        </div>
        <Button variant="secondary" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}><Icon name="chevron" className={cn("transition-transform", open && "rotate-90")} />Filter{hidden > 0 && ` (${hidden})`}</Button>
        {count > 0 && <Button variant="ghost" onClick={() => { setText(""); onChange(NO_FILTERS); }}>Hapus filter</Button>}
      </div>
      <div id={panel} hidden={!open} className={cn("grid gap-4 rounded-xl border border-border bg-panel p-4 xs:grid-cols-2 lg:grid-cols-3", !open && "hidden")}>
        <Choice label="Jenis" value={filters.type ?? ANY} onChange={(value) => onChange({ type: value === ANY ? undefined : value as PortfolioTransactionType })}>
          <SelectItem value={ANY}>Semua jenis</SelectItem>
          {TYPE_GROUPS.map(({ label, types }) => <SelectGroup key={label}><SelectLabel>{label}</SelectLabel>{types.map((type) => <SelectItem key={type} value={type}>{TYPE_LABELS[type]}</SelectItem>)}</SelectGroup>)}
        </Choice>
        <Choice label="Instrumen" value={filters.instrumentId ?? ANY} onChange={(value) => onChange({ instrumentId: value === ANY ? undefined : value })}>
          <SelectItem value={ANY}>Semua instrumen</SelectItem>
          {!known(filters.instrumentId, instruments) && <SelectItem value={filters.instrumentId ?? ""}>Instrumen yang dipilih</SelectItem>}
          {instruments?.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
        </Choice>
        <Choice label="Tujuan" value={filters.goalId ?? ANY} onChange={(value) => onChange({ goalId: value === ANY ? undefined : value })}>
          <SelectItem value={ANY}>Semua tujuan</SelectItem>
          {!known(filters.goalId, goals) && <SelectItem value={filters.goalId ?? ""}>{goals === undefined ? "Tujuan yang dipilih" : "Tujuan di arsip"}</SelectItem>}
          {goals?.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
        </Choice>
        <Day label="Dari tanggal" value={filters.from} max={filters.to} onChange={(from) => onChange({ from })} />
        <Day label="Sampai tanggal" value={filters.to} min={filters.from} onChange={(to) => onChange({ to })} />
        <Choice label="Status" value={filters.status} onChange={(value) => onChange({ status: value as TransactionFilters["status"] })}>
          {Object.entries(STATUSES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
        </Choice>
      </div>
    </form>
  );
}

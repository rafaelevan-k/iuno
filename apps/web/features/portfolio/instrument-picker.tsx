"use client";

import { Command } from "cmdk";
import { useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/input";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { searchInstruments, type KnownInstrument } from "@/lib/instrument-search";
import { cn } from "@/lib/utils";

const SHOWN = 30;
const NEW = "new-instrument";

const describe = ({ assetClass, symbol }: KnownInstrument) => `${ASSET_CLASS_LABELS[assetClass]}${symbol ? ` · ${symbol}` : ""}`;

type InstrumentPickerProps = {
  /** Undefined until the catalog has loaded. */
  instruments: readonly KnownInstrument[] | undefined;
  selected: KnownInstrument | undefined;
  /** These come first: what a transaction of this type is usually about. */
  usual: readonly KnownInstrument["assetClass"][];
  disabled: boolean;
  /** Without an instrument is fine too, so the list stays away until something is typed. */
  optional?: boolean;
  onSelect: (id: string) => void;
  /** Left out where only what is in the catalog can be chosen. */
  onNew?: (name: string) => void;
  control: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined };
  ref?: React.Ref<HTMLInputElement>;
};

/** Searches the catalog first, so an instrument is only recorded as new when it is not there. */
export function InstrumentPicker({ instruments, selected, usual, disabled, optional = false, onSelect, onNew, control, ref }: InstrumentPickerProps) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const matches = searchInstruments(query, instruments ?? []);
    const isUsual = ({ assetClass }: KnownInstrument) => usual.includes(assetClass);
    return [...matches.filter(isUsual), ...matches.filter((item) => !isUsual(item))];
  }, [query, instruments, usual]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
        <span className="grid min-w-0 gap-0.5 text-sm"><strong className="font-strong wrap-anywhere">{selected.name}</strong><span className="text-xs text-muted-foreground">{describe(selected)}</span></span>
        <Button variant="secondary" disabled={disabled} aria-label={optional ? "Lepas instrumen" : "Ganti instrumen"} onClick={() => { setQuery(""); onSelect(""); }}>{optional ? "Lepas" : "Ganti"}</Button>
      </div>
    );
  }

  const name = query.trim();
  const waiting = optional && name === "";
  const shown = waiting ? [] : found.slice(0, SHOWN);
  return (
    <Command label="Instrumen" shouldFilter={false} loop className="grid gap-2">
      <Command.Input
        ref={ref}
        {...control}
        value={query}
        onValueChange={setQuery}
        disabled={disabled}
        placeholder="Cari nama atau kode"
        className={cn(fieldClassName, "h-touch")}
      />
      <Command.List label="Instrumen yang cocok" className={cn("max-h-56 overflow-y-auto rounded-md border border-border p-1", waiting && "hidden")}>
        {shown.map((instrument) => (
          <Command.Item key={instrument.id} value={instrument.id} onSelect={() => { setQuery(""); onSelect(instrument.id); }} className={ITEM}>
            <span className="grid min-w-0 gap-0.5"><span className="wrap-anywhere">{instrument.name}</span><span className="text-xs text-muted-foreground">{describe(instrument)}</span></span>
          </Command.Item>
        ))}
        {onNew && (
          <Command.Item value={NEW} onSelect={() => onNew(name)} className={cn(ITEM, "text-iuno-blue-soft")}>
            <Icon name="plus" className="size-4 shrink-0" /><span className="wrap-anywhere">{name ? `Catat “${name}” sebagai instrumen baru` : "Catat instrumen baru"}</span>
          </Command.Item>
        )}
      </Command.List>
      <p role="status" className="m-0 text-xs text-muted-foreground">
        {instruments === undefined ? `Katalog belum dapat dimuat.${onNew ? " Kamu tetap bisa mencatat instrumen baru." : ""}`
          : instruments.length === 0 ? onNew ? "Katalog masih kosong. Catat instrumen baru untuk memulai." : "Tidak ada instrumen lain di katalog."
          : waiting ? ""
          : found.length === 0 ? "Tidak ada yang cocok di katalog."
          : found.length > SHOWN ? `Menampilkan ${SHOWN} dari ${found.length}. Ketik untuk mempersempit.` : `${found.length} instrumen cocok.`}
      </p>
    </Command>
  );
}

const ITEM = "flex min-h-touch cursor-pointer items-center gap-2.5 rounded-sm px-3 py-2 text-sm data-[selected=true]:bg-accent";

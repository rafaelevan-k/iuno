import type { Instrument } from "@iuno/contracts";
import { useId, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { InstrumentPicker } from "@/features/portfolio/instrument-picker";
import { describeInstrument } from "@/lib/asset-classes";
import { useFocusAfterRender } from "@/lib/use-focus-after-render";

type InstrumentChoiceProps = {
  label: string;
  hint: string;
  /** Says so next to the label, as a field of a form does. */
  optional?: boolean;
  /** Undefined until the catalog has loaded. */
  instruments: readonly Instrument[] | undefined;
  /** These cannot be chosen here. */
  unavailable: readonly string[];
  selected: readonly string[];
  max: number;
  disabled: boolean;
  onChange: (ids: string[]) => void;
};

/** Any number of instruments from the catalog. */
export function InstrumentChoice({ label, hint, optional = true, instruments, unavailable, selected, max, disabled, onChange }: InstrumentChoiceProps) {
  const id = useId();
  const [searching, setSearching] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const focus = useFocusAfterRender();
  const close = () => { setSearching(false); focus(() => add.current); };
  return (
    <div role="group" aria-labelledby={id} aria-describedby={`${id}-hint`} className="grid gap-3">
      <div className="grid gap-1">
        <p id={id} className="m-0 text-sm font-strong">{label}{optional && <span className="font-normal text-muted-foreground"> (opsional)</span>}</p>
        <p id={`${id}-hint`} className="m-0 text-xs leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      {selected.length > 0 && (
        <ul className="m-0 grid list-none gap-2 p-0">
          {selected.map((instrumentId) => {
            const instrument = instruments?.find((item) => item.id === instrumentId);
            const name = instrument?.name ?? "Instrumen";
            return (
              <li key={instrumentId} className="flex items-center justify-between gap-3 rounded-md bg-iuno-blue/8 py-1 pr-1 pl-3">
                <span className="grid min-w-0 gap-0.5 text-sm"><strong className="font-strong wrap-anywhere">{name}</strong>{instrument && <span className="text-xs text-muted-foreground">{describeInstrument(instrument)}</span>}</span>
                <IconButton icon="close" label={`Lepas ${name}`} disabled={disabled} onClick={() => { onChange(selected.filter((other) => other !== instrumentId)); focus(() => searching ? search.current : add.current); }} />
              </li>
            );
          })}
        </ul>
      )}
      {searching
        ? (
          <div className="grid justify-items-start gap-2">
            <div className="w-full">
              <InstrumentPicker
                ref={search}
                instruments={instruments?.filter((item) => !selected.includes(item.id) && !unavailable.includes(item.id))}
                selected={undefined}
                usual={[]}
                disabled={disabled}
                onSelect={(chosen) => { onChange([...selected, chosen]); close(); }}
                control={{ id: `${id}-search`, "aria-invalid": false, "aria-describedby": undefined }}
              />
            </div>
            <Button variant="ghost" onClick={close}>Tutup pencarian</Button>
          </div>
        )
        : <Button ref={add} variant="secondary" className="justify-self-start" aria-label={`Tambah instrumen: ${label}`} disabled={disabled || selected.length >= max} onClick={() => { setSearching(true); focus(() => search.current); }}><Icon name="plus" />Tambah instrumen</Button>}
      {selected.length >= max && <p className="m-0 text-xs text-muted-foreground">Paling banyak {max} instrumen.</p>}
    </div>
  );
}

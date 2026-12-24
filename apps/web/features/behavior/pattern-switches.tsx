import { BehaviorSignalTypeSchema, type BehaviorSignalType, type Settings } from "@iuno/contracts";
import { useId } from "react";
import { Switch } from "@/components/ui/switch";
import { SIGNALS } from "./signal-texts";

type PatternSwitchesProps = {
  settings: Settings;
  /** The change that is being saved. */
  changing: { type: BehaviorSignalType; on: boolean } | null;
  onChange: (type: BehaviorSignalType, on: boolean) => void;
};

/** Which patterns Iuno looks for. */
export function PatternSwitches({ settings, changing, onChange }: PatternSwitchesProps) {
  const groupId = useId();
  return (
    <ul className="m-0 grid list-none gap-0 rounded-xl border border-border bg-panel px-4 py-1 xs:px-5 sm:px-6">
      {BehaviorSignalTypeSchema.options.map((type) => {
        const id = `${groupId}-${type}`;
        return (
          <li key={type} className="flex items-start justify-between gap-4 border-t border-border py-4 first:border-t-0">
            <div className="grid min-w-0 gap-1">
              <label htmlFor={id} className="cursor-pointer text-sm font-strong">{SIGNALS[type].name}</label>
              <p id={`${id}-about`} className="m-0 text-sm leading-relaxed text-muted-foreground">{SIGNALS[type].looksFor}</p>
            </div>
            {/* Disabling it while it is saved would take the focus away. */}
            <Switch id={id} aria-describedby={`${id}-about`} checked={changing?.type === type ? changing.on : settings.behaviorSignals[type]} onCheckedChange={(on) => { if (changing === null) onChange(type, on); }} className="mt-0.5" />
          </li>
        );
      })}
    </ul>
  );
}

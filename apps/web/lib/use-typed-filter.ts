import { useEffect, useEffectEvent, useState } from "react";

/** Long enough to finish a word. */
const TYPING_PAUSE_MS = 350;

/** A text that takes effect once typing stops. `applied` is what is in effect now, such as what the address says. */
export function useTypedFilter(applied: string | undefined, onApply: (value: string | undefined) => void) {
  const [text, setText] = useState(applied ?? "");
  const [known, setKnown] = useState(applied);
  // It can change in another way too, such as "Hapus filter".
  if (known !== applied) {
    setKnown(applied);
    if ((applied ?? "") !== text.trim()) setText(applied ?? "");
  }
  const wanted = text.trim() || undefined;
  const apply = useEffectEvent(() => onApply(wanted));
  useEffect(() => {
    if (wanted === applied) return;
    const timer = setTimeout(() => apply(), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [wanted, applied]);

  return { text, setText, /** For Enter: without the pause. */ applyNow: () => { if (wanted !== applied) onApply(wanted); } };
}

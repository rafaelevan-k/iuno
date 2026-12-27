"use client";

import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { formatMoneyInput, readPastedMoney, readTypedMoney } from "@/lib/money-input";
import { cn } from "@/lib/utils";

type DecimalInputProps = Omit<React.ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "onPaste" | "type" | "inputMode"> & {
  /** A decimal string as the API uses it, such as "2200000.5", or "" when empty. */
  value: string;
  onChange: (value: string) => void;
  /** The most decimals that can be typed. */
  fractionDigits: number;
  prefix?: string;
};

/** What the caret moves over: everything but the separators that we add. */
const countCharacters = (text: string) => text.replace(/[^\d,]/g, "").length;

function placeCaret(text: string, charactersAfter: number) {
  let position = text.length;
  for (let left = charactersAfter; left > 0 && position > 0;) if (text[--position] !== ".") left -= 1;
  return position;
}

/** An exact number, with its thousands separated while typing. */
function DecimalInput({ value, onChange, onBlur, className, ref, fractionDigits, prefix, ...props }: DecimalInputProps) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current as HTMLInputElement);
  // The text can hold more than the value: "2.200," is still 2200.
  const [edit, setEdit] = useState<{ value: string; text: string; caret: number | null }>({ value, text: formatMoneyInput(value), caret: null });
  const [pasteFailed, setPasteFailed] = useState(false);
  if (value !== edit.value) setEdit({ value, text: formatMoneyInput(value), caret: null });

  // React moves the caret to the end when the text is not what was typed.
  useLayoutEffect(() => {
    if (edit.caret !== null) input.current?.setSelectionRange(edit.caret, edit.caret);
  }, [edit]);

  /** Takes the text around the caret. Returns whether it is an amount. */
  function apply(before: string, after: string) {
    const read = readTypedMoney(before + after, fractionDigits);
    const next = read ?? edit;
    setEdit({ value: next.value, text: next.text, caret: placeCaret(next.text, countCharacters(after)) });
    if (next.value !== edit.value) onChange(next.value);
    return read !== null;
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const { value: text, selectionStart } = event.currentTarget;
    const caret = selectionStart ?? text.length;
    let before = text.slice(0, caret);
    let after = text.slice(caret);
    const { inputType = "" } = event.nativeEvent as InputEvent;
    // Only a separator was deleted, and it would come right back: delete the digit next to it.
    // Another amount can have one character less too, when it replaces everything at once.
    if (inputType.startsWith("delete") && text.length === edit.text.length - 1 && countCharacters(text) === countCharacters(edit.text)) {
      if (inputType === "deleteContentForward") after = after.slice(1);
      else before = before.slice(0, -1);
    }
    setPasteFailed(false);
    apply(before, after);
  }

  function handlePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const { value: text, selectionStart, selectionEnd, readOnly } = event.currentTarget;
    if (readOnly) return;
    event.preventDefault();
    const pasted = readPastedMoney(event.clipboardData.getData("text"), fractionDigits);
    setPasteFailed(pasted === null || !apply(text.slice(0, selectionStart ?? 0) + formatMoneyInput(pasted), text.slice(selectionEnd ?? text.length)));
  }

  return (
    <div data-slot="money-input" className="grid gap-2">
      <div className="relative">
        {prefix && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-muted-foreground md:text-sm">{prefix}</span>}
        <Input
          ref={input}
          inputMode="decimal"
          autoComplete="off"
          className={cn(prefix && "pl-10", "tabular-nums", className)}
          value={edit.text}
          onChange={handleChange}
          onPaste={handlePaste}
          onBlur={(event) => {
            setEdit({ value, text: formatMoneyInput(value), caret: null });
            onBlur?.(event);
          }}
          {...props}
        />
      </div>
      {pasteFailed && <p role="alert" className="m-0 text-sm text-warning">Teks yang ditempel tidak terbaca sebagai {prefix ? "nominal Rupiah" : "angka"}, jadi isiannya tidak diubah.</p>}
    </div>
  );
}

/** An amount in Rupiah. */
function MoneyInput(props: Omit<DecimalInputProps, "fractionDigits" | "prefix">) {
  return <DecimalInput fractionDigits={MONEY_FRACTION_DIGITS} prefix="Rp" {...props} />;
}

export { DecimalInput, MoneyInput };

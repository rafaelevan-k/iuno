import { formatDateTime, formatMoney, formatPercent, formatQuantity, NO_VALUE, signOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Rendered as `<data>`: page styles restyle bare spans, which must not reach the figures. */
type ValueProps = Omit<React.ComponentProps<"data">, "children" | "value"> & { value: string | null | undefined };
/** `signed` is for gains and losses: it adds "+" and the matching color. */
type SignedProps = ValueProps & { signed?: boolean };

function Missing({ className }: { className?: string }) {
  return <data value="" className={className}><i aria-hidden="true" className="not-italic">{NO_VALUE}</i><b className="sr-only">Tidak tersedia</b></data>;
}

/** Page styles come after utilities, so the sign's color has to insist. */
const signColor = (value: SignedProps["value"], signed?: boolean) => {
  const sign = signed ? signOf(value) : 0;
  return sign > 0 ? "text-positive!" : sign < 0 ? "text-negative!" : undefined;
};

export function Money({ value, currency, signed, fractionDigits, className, ...props }: SignedProps & { currency?: string; fractionDigits?: number }) {
  const text = formatMoney(value, { currency, signed, fractionDigits });
  if (text === null) return <Missing className={className} />;
  // Otherwise a line may end between the minus and the amount.
  return <data value={value ?? ""} className={cn("tabular-nums whitespace-nowrap", signColor(value, signed), className)} {...props}>{text}</data>;
}

/** Takes percent, not a fraction. */
export function Percent({ value, signed, fractionDigits, className, ...props }: SignedProps & { fractionDigits?: number }) {
  const text = formatPercent(value, { signed, fractionDigits });
  if (text === null) return <Missing className={className} />;
  return <data value={value ?? ""} className={cn("tabular-nums", signColor(value, signed), className)} {...props}>{text}</data>;
}

export function Quantity({ value, unit = "unit", className, ...props }: ValueProps & { unit?: string }) {
  const text = formatQuantity(value);
  if (text === null) return <Missing className={className} />;
  return <data value={value ?? ""} className={cn("tabular-nums", className)} {...props}>{text} {unit}</data>;
}

/** An instant from the API, shown in WIB. */
export function DateTime({ value, ...props }: Omit<React.ComponentProps<"time">, "children" | "dateTime"> & { value: string | null | undefined }) {
  const text = formatDateTime(value);
  if (text === null || value == null) return <Missing className={props.className} />;
  return <time dateTime={value} {...props}>{text}</time>;
}

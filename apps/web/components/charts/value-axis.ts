/** A difference smaller than this part of the value is drawn as small as it is. */
const SMALLEST_SPAN = 0.005;
const TICK_COUNT = 5;

function formatWith(maximumFractionDigits: number, notation: "compact" | "standard") {
  const number = new Intl.NumberFormat("id-ID", { notation, maximumFractionDigits });
  return (value: number) => number.format(value);
}

/**
 * An axis that fits the values, but never zooms in so far that a loss of one
 * rupiah looks like a crash. Its labels have the digits to tell the ticks apart.
 */
export function valueAxis(values: readonly number[]): { domain?: [number, number]; format: (value: number) => string } {
  const largest = values.reduce((sofar, value) => Math.max(sofar, Math.abs(value)), 0);
  if (largest === 0) return { format: formatWith(2, "standard") };
  const [least, most] = values.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);
  const span = Math.max(most - least, largest * SMALLEST_SPAN);
  const padding = (span - (most - least)) / 2;

  // Compact labels count in thousands, millions, and so on.
  const isCompact = largest >= 10_000;
  const unit = isCompact ? 1000 ** Math.floor(Math.log10(largest) / 3) : 1;
  const digits = Math.ceil(-Math.log10(span / (TICK_COUNT - 1) / unit));
  return {
    ...(padding > 0 && { domain: [least - padding, most + padding] }),
    format: formatWith(Math.min(6, Math.max(2, digits)), isCompact ? "compact" : "standard"),
  };
}

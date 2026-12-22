/**
 * Display formats for values from the API. Amounts arrive as decimal strings
 * and stay strings: `Number` would lose digits. A value that is missing or not
 * a decimal gives `null`, never zero, so a page cannot show it as a real amount.
 */

const LOCALE = "id-ID";
const TIME_ZONE = "Asia/Jakarta";
const JAKARTA_OFFSET = "+07:00";
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DECIMAL = /^-?\d+(\.\d+)?$/;

/** What pages show in place of a missing value. */
export const NO_VALUE = "—";

type Input = string | null | undefined;
type NumberOptions = {
  /** Adds "+" to gains. Losses always carry "-". */
  signed?: boolean;
};

function formatDecimal(value: Input, options: Intl.NumberFormatOptions, signed = false): string | null {
  if (value == null || !DECIMAL.test(value)) return null;
  return new Intl.NumberFormat(LOCALE, { ...options, signDisplay: signed ? "exceptZero" : "negative" }).format(value as `${number}`);
}

/** Shows sen only when there are any: "Rp 200.000", "Rp 250.000,50". */
export function formatMoney(value: Input, { currency = "IDR", signed }: NumberOptions & { currency?: string } = {}) {
  return formatDecimal(value, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: "stripIfInteger" }, signed);
}

/** Takes percent, not a fraction: "41.46" gives "41,46%". */
export function formatPercent(value: Input, { signed }: NumberOptions = {}) {
  const number = formatDecimal(value, { maximumFractionDigits: 2 }, signed);
  return number === null ? null : `${number}%`;
}

/** Units, with every decimal the ledger stores: "131.280400" gives "131,2804". */
export function formatQuantity(value: Input) {
  return formatDecimal(value, { maximumFractionDigits: 6 });
}

export function signOf(value: Input): -1 | 0 | 1 {
  if (value == null || !DECIMAL.test(value) || !/[1-9]/.test(value)) return 0;
  return value.startsWith("-") ? -1 : 1;
}

function formatTime(value: Input, options: Intl.DateTimeFormatOptions): string | null {
  const date = new Date(value ?? NaN);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: TIME_ZONE }).format(date);
}

/** "20 Des 2026, 10.00 WIB", whatever the time zone of the device. */
export function formatDateTime(value: Input) {
  const text = formatTime(value, { dateStyle: "medium", timeStyle: "short" });
  return text === null ? null : `${text} WIB`;
}

/** The day it was in Jakarta: "20 Des 2026". */
export function formatDate(value: Input) {
  return formatTime(value, { dateStyle: "medium" });
}

/** For `<input type="datetime-local">`, which has no time zone of its own. */
export function toJakartaInput(date: Date) {
  return new Date(date.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 16);
}

/** The date in Jakarta, for `<input type="date">`. */
export const todayInJakarta = () => toJakartaInput(new Date()).slice(0, 10);

export function fromJakartaInput(value: string) {
  return new Date(`${value}${JAKARTA_OFFSET}`).toISOString();
}

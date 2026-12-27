/**
 * Display formats for values from the API. Amounts arrive as decimal strings
 * and stay strings: `Number` would lose digits. A value that is missing or not
 * a decimal gives `null`, never zero, so a page cannot show it as a real amount.
 */

const LOCALE = "id-ID";
const TIME_ZONE = "Asia/Jakarta";
const JAKARTA_OFFSET = "+07:00";
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DECIMAL = /^-?\d+(\.\d+)?$/;

/** What pages show in place of a missing value. */
export const NO_VALUE = "—";

type Input = string | null | undefined;
type NumberOptions = {
  /** Adds "+" to gains. Losses always carry "-". */
  signed?: boolean;
};
type PercentOptions = NumberOptions & {
  /** The most decimals to show. A coupon of 6.625% needs three. */
  fractionDigits?: number;
};
type MoneyOptions = NumberOptions & {
  currency?: string;
  /** The most decimals to show. A price per unit has more than an amount. */
  fractionDigits?: number;
};

/** Making a formatter takes much longer than using it, and one page shows many amounts. */
function keep<Options, Format>(make: (options: Options) => Format) {
  const made = new Map<string, Format>();
  return (options: Options) => {
    const key = JSON.stringify(options);
    const format = made.get(key) ?? make(options);
    made.set(key, format);
    return format;
  };
}
const numberFormat = keep((options: Intl.NumberFormatOptions) => new Intl.NumberFormat(LOCALE, options));
const timeFormat = keep((options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: TIME_ZONE }));
const ageFormat = keep((options: Intl.RelativeTimeFormatOptions) => new Intl.RelativeTimeFormat(LOCALE, options));

function formatDecimal(value: Input, options: Intl.NumberFormatOptions, signed = false): string | null {
  if (value == null || !DECIMAL.test(value)) return null;
  return numberFormat({ ...options, signDisplay: signed ? "exceptZero" : "negative" }).format(value as `${number}`);
}

/** Shows sen only when there are any: "Rp 200.000", "Rp 250.000,50". */
export function formatMoney(value: Input, { currency = "IDR", signed, fractionDigits = 2 }: MoneyOptions = {}) {
  return formatDecimal(value, { style: "currency", currency, minimumFractionDigits: Math.min(2, fractionDigits), maximumFractionDigits: fractionDigits, trailingZeroDisplay: "stripIfInteger" }, signed);
}

/** Takes percent, not a fraction: "41.46" gives "41,46%". */
export function formatPercent(value: Input, { signed, fractionDigits = 2 }: PercentOptions = {}) {
  const number = formatDecimal(value, { maximumFractionDigits: fractionDigits }, signed);
  return number === null ? null : `${number}%`;
}

/** The difference between two percentages: "12.50" gives "12,5 poin persentase". */
export function formatPercentPoints(value: Input, { signed }: NumberOptions = {}) {
  const number = formatDecimal(value, { maximumFractionDigits: 2 }, signed);
  return number === null ? null : `${number} poin persentase`;
}

/** "2.5802" gives "2,58". */
export function formatNumber(value: Input) {
  return formatDecimal(value, { maximumFractionDigits: 2 });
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
  return Number.isNaN(date.getTime()) ? null : timeFormat(options).format(date);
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

/** How many days ago that was in Jakarta: "hari ini", "3 hari yang lalu". */
export function formatAge(value: Input, now = new Date()) {
  const date = new Date(value ?? NaN);
  if (Number.isNaN(date.getTime())) return null;
  const dayOf = (moment: Date) => Math.floor((moment.getTime() + JAKARTA_OFFSET_MS) / DAY_MS);
  return ageFormat({ numeric: "auto" }).format(dayOf(date) - dayOf(now), "day");
}

/** For `<input type="datetime-local">`, which has no time zone of its own. */
export function toJakartaInput(date: Date) {
  return new Date(date.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 16);
}

/** The last moment of a date in Jakarta. */
export const endOfJakartaDate = (date: string) => new Date(`${date}T23:59:59.999${JAKARTA_OFFSET}`).toISOString();

/** The date in Jakarta, for `<input type="date">`. */
export const todayInJakarta = () => toJakartaInput(new Date()).slice(0, 10);

export function fromJakartaInput(value: string) {
  return new Date(`${value}${JAKARTA_OFFSET}`).toISOString();
}

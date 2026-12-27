/**
 * Everything that may leave in a log, a trace, a metric, or an error report. It
 * is a list of what is let through, not of what is held back: something new is
 * dropped until somebody decides here what it may look like. So nobody has to
 * recognize an amount, an email, or a line of a journal in order to keep it in.
 */

const matches = (pattern: RegExp) => (value: unknown): value is string => typeof value === "string" && pattern.test(value);
const wholeBetween = (least: number, most: number) => (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= least && value <= most;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = matches(UUID);
/** A name that a programmer chose, such as `create_recommendation`. A key or a password has digits. */
const isWord = matches(/^[a-z]{1,30}(?:_[a-z]{1,30}){0,5}$/);
const isMethod = matches(/^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/);
/** Such as `/v1/goals/:goalId`: the address as it is in the code, with names where the values go. */
const isRoute = matches(/^(?:\/(?:v\d|[a-z][a-z-]{0,39}|:[A-Za-z]{1,30}|\*[a-z]{1,20})){1,10}$|^\/$/);
/** Long enough for a day, which nothing here takes. */
const isMilliseconds = wholeBetween(0, 86_400_000);

const FIELDS = {
  traceId: isId,
  jobId: isId,
  method: isMethod,
  route: isRoute,
  status: wholeBetween(100, 599),
  durationMs: isMilliseconds,
  delayMs: isMilliseconds,
  attempt: wholeBetween(0, 100),
  /** The class of an error. */
  errorType: matches(/^[A-Z][A-Za-z]{2,59}$/),
  /** Such as `TIMEOUT`, or the five characters that PostgreSQL gives. Those begin with a known class, so 50000 is not one. */
  errorCode: matches(/^(?:[A-Z][A-Z_]{2,59}|[a-z]{1,30}(?:_[a-z]{1,30}){0,5}|(?:0[8A]|2[2358]|40|42|5[3578]|P0|XX)[0-9A-Z]{3})$/),
  jobType: isWord,
  outcome: isWord,
  stage: isWord,
  purpose: isWord,
  provider: isWord,
  assetClass: isWord,
} as const satisfies Record<string, (value: unknown) => value is string | number>;

export type FieldName = keyof typeof FIELDS;
export type Fields = { [Name in FieldName]?: (typeof FIELDS)[Name] extends (value: unknown) => value is infer Value ? Value | undefined : never };

/** Leaves only what is on the list and looks the way it should. */
export function safeFields(given: Readonly<Record<string, unknown>> | undefined): Fields {
  const kept = Object.entries(FIELDS).flatMap(([name, isSafe]) => {
    const value = given?.[name];
    return isSafe(value) ? [[name, value]] : [];
  });
  return Object.fromEntries(kept) as Fields;
}

/** The address without its query and with a name where an ID is. Anything else that is not a plain word is masked too. */
export function safePath(address: string): string {
  const path = address.replace(/^[a-z]+:\/\/[^/]*/i, "").split(/[?#]/, 1)[0] ?? "";
  const masked = path.split("/").filter(Boolean).slice(0, 10)
    .map((segment) => /^(?:v\d|[a-z][a-z-]{0,39})$/.test(segment) ? segment : UUID.test(segment) ? ":id" : ":value");
  return `/${masked.join("/")}`;
}

export { isRoute, isMethod };

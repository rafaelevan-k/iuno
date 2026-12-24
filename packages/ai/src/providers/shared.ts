import { AiError, type AiResponse } from "../provider.js";

/** Codes are fixed words. Anything else may repeat what was sent. */
export const codeOf = (value: unknown) => typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : undefined;

/** For the log: a status and a code, as far as there are any. */
export const detailOf = (status: number | undefined, code: unknown) => [status, codeOf(code)].filter((part) => part !== undefined).join(" ") || undefined;

/** Seconds or a date in the one, milliseconds in the other. */
export function retryAfterOf(headers: Headers | undefined): number | undefined {
  const milliseconds = headers?.get("retry-after-ms");
  if (milliseconds != null && /^\d+(\.\d+)?$/.test(milliseconds)) return Math.ceil(Number(milliseconds));
  const value = headers?.get("retry-after");
  if (value == null) return undefined;
  const wait = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  return Number.isNaN(wait) ? undefined : Math.max(0, Math.ceil(wait));
}

/** Reads the JSON that a model wrote. It was paid for, whatever it is. */
export function parseAnswer(text: string, answer: Omit<AiResponse, "output">): AiResponse {
  try {
    return { output: JSON.parse(text) as unknown, ...answer };
  } catch {
    throw new AiError("invalid_output", { usage: answer.usage, detail: "not_json" });
  }
}

/** Something went wrong on the way, before there was a status. Its words may repeat what was sent. */
export const unreachable = (error: unknown) => new AiError("unavailable", { detail: error instanceof Error ? error.name : undefined });

type Schema = Readonly<Record<string, unknown>>;

/**
 * Turns what a provider cannot enforce into a description, so that a model still
 * reads it. Nothing gets lost: every answer is checked against the whole schema.
 */
export function describeKeywords(schema: Schema, isEnforced: (keyword: string, value: unknown) => boolean): Record<string, unknown> {
  const told: string[] = [];
  const kept = Object.entries(schema).flatMap(([keyword, value]): [string, unknown][] => {
    if (!isEnforced(keyword, value)) {
      told.push(`${keyword}: ${JSON.stringify(value)}`);
      return [];
    }
    // The names in here belong to Iuno, whatever they look like.
    if (keyword === "properties") return [[keyword, Object.fromEntries(Object.entries(value as Record<string, Schema>).map(([name, property]) => [name, describeKeywords(property, isEnforced)]))]];
    if (keyword === "items") return [[keyword, describeKeywords(value as Schema, isEnforced)]];
    return [[keyword, value]];
  });
  return { ...Object.fromEntries(kept), ...(told.length === 0 ? {} : { description: told.join(", ") }) };
}

/** What every provider knows that can enforce a schema at all. */
const COMMON_KEYWORDS: ReadonlySet<string> = new Set(["type", "properties", "required", "additionalProperties", "items", "enum"]);
export const toCommonSchema = (schema: Schema) => describeKeywords(schema, (keyword) => COMMON_KEYWORDS.has(keyword));

/** Counts of a provider that leaves out what is zero. */
export const countOf = (value: number | null | undefined) => value ?? 0;


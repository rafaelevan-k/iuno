import { describe, expect, it } from "vitest";

import { EXPLANATION_TASK } from "../explanation/index.js";
import { toJsonSchema } from "../json-schema.js";
import { describeKeywords, retryAfterOf, toCommonSchema } from "./shared.js";

/** Every keyword in a schema, without the names that Iuno gave to its properties. */
function keywordsIn(schema: Readonly<Record<string, unknown>>): string[] {
  return Object.entries(schema).flatMap(([keyword, value]) => [
    keyword,
    ...(keyword === "properties" ? Object.values(value as Record<string, Record<string, unknown>>).flatMap(keywordsIn) : keyword === "items" ? keywordsIn(value as Record<string, unknown>) : []),
  ]);
}

describe("what is left of a schema", () => {
  it("only has what every provider knows", () => {
    expect([...new Set(keywordsIn(toCommonSchema(toJsonSchema(EXPLANATION_TASK.output))))].sort()).toEqual(["additionalProperties", "description", "enum", "items", "properties", "required", "type"]);
  });

  it("still says what is not enforced", () => {
    expect(describeKeywords({ type: "array", maxItems: 3, items: { type: "string", pattern: "^a$" } }, (keyword) => keyword !== "maxItems" && keyword !== "pattern"))
      .toEqual({ type: "array", items: { type: "string", description: 'pattern: "^a$"' }, description: "maxItems: 3" });
  });

  it("keeps a property that is called like a keyword", () => {
    const schema = { type: "object", properties: { maxItems: { type: "string" } }, required: ["maxItems"] };
    expect(toCommonSchema(schema)).toEqual(schema);
  });
});

describe("how long to wait", () => {
  it.each([
    [{ "retry-after": "7" }, 7_000],
    [{ "retry-after": "0.25" }, 250],
    [{ "retry-after-ms": "1200.5", "retry-after": "7" }, 1_201],
    [{ "retry-after": "Mon, 01 Jan 2024 00:00:00 GMT" }, 0],
    [{ "retry-after": "soon" }, undefined],
    [{}, undefined],
  ])("%j", (headers, wait) => {
    expect(retryAfterOf(new Headers(headers as Record<string, string>))).toBe(wait);
  });

  it("is unknown without headers", () => {
    expect(retryAfterOf(undefined)).toBeUndefined();
  });
});

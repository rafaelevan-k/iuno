import { describe, expect, it } from "vitest";

import { EXPLANATION_TASK } from "./explanation/index.js";
import { toJsonSchema } from "./json-schema.js";

type Node = Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);

/** Every schema inside a schema, with how deep it is. */
function* walk(node: Node, depth = 1): Generator<[Node, number]> {
  yield [node, depth];
  for (const child of Object.values((node["properties"] ?? {}) as Record<string, Node>)) yield* walk(child, depth + 1);
  if (isNode(node["items"])) yield* walk(node["items"], depth + 1);
}

/** What "strict" structured output allows: https://developers.openai.com/api/docs/guides/structured-outputs */
describe("the schema of an explanation", () => {
  const schema = toJsonSchema(EXPLANATION_TASK.output);
  const nodes = [...walk(schema)];

  it("is an object at the top and not too deep", () => {
    expect(schema["type"]).toBe("object");
    expect(Math.max(...nodes.map(([, depth]) => depth))).toBeLessThanOrEqual(10);
  });

  it("requires every field and allows no others", () => {
    const objects = nodes.filter(([node]) => node["type"] === "object");
    expect(objects.length).toBeGreaterThan(5);
    for (const [node] of objects) {
      expect(node["additionalProperties"]).toBe(false);
      expect(node["required"]).toEqual(Object.keys(node["properties"] as Node));
    }
  });

  it("uses only keywords that can be enforced", () => {
    const known = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "pattern", "minItems", "maxItems"]);
    expect([...new Set(nodes.flatMap(([node]) => Object.keys(node)))].filter((keyword) => !known.has(keyword))).toEqual([]);
  });
});

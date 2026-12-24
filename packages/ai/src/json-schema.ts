import { z } from "zod";

/** Not every provider knows these, and a limit on the length would cut a sentence in half. They are checked afterwards. */
const CHECKED_AFTERWARDS = ["minLength", "maxLength"] as const;

/** The shape of an answer in the part of JSON Schema that providers can enforce. */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, ...shape } = z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      for (const keyword of CHECKED_AFTERWARDS) delete jsonSchema[keyword];
    },
  });
  void _dialect;
  return shape;
}

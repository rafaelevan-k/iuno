import { describe, expect, it } from "vitest";
import { z } from "zod";

import { CreateProductEventSchema } from "./product-events.js";

const subjectId = "0b6a4f0e-4c1d-4e2f-8a7b-6c5d4e3f2a1b";

describe("an event about how Iuno is used", () => {
  it("has a name from the list", () => {
    expect(CreateProductEventSchema.safeParse({ name: "app_started", subjectId }).success).toBe(true);
    expect(CreateProductEventSchema.safeParse({ name: "dashboard_shown", subjectId, durationMs: 1_250 }).success).toBe(true);
    expect(CreateProductEventSchema.safeParse({ name: "salary_entered", subjectId }).success).toBe(false);
  });

  it("refuses anything besides", () => {
    for (const more of [{ amount: "17654321" }, { note: "Saya takut" }, { durationMs: 5 }]) expect(CreateProductEventSchema.safeParse({ name: "recommendation_opened", subjectId, ...more }).success).toBe(false);
    expect(CreateProductEventSchema.safeParse({ name: "dashboard_shown", subjectId, durationMs: 17_654_321 }).success).toBe(false);
    expect(CreateProductEventSchema.safeParse({ name: "app_started", subjectId: "Rani" }).success).toBe(false);
  });

  // When this fails: a text, or a number without a limit, is a way for financial data to get in.
  it("has no property that could hold a text or an amount", () => {
    const { oneOf = [] } = z.toJSONSchema(CreateProductEventSchema) as { oneOf?: { additionalProperties: boolean; properties: Record<string, { type?: string; const?: string; format?: string; maximum?: number }> }[] };
    expect(oneOf.length).toBeGreaterThan(0);
    for (const { additionalProperties, properties } of oneOf) {
      expect(additionalProperties).toBe(false);
      for (const { const: fixed, format, type, maximum = Infinity } of Object.values(properties)) {
        expect(fixed !== undefined || format === "uuid" || (type === "integer" && maximum <= 600_000)).toBe(true);
      }
    }
  });
});

import { z } from "zod";

/** A tab from when it is opened until it is closed, under a number that says nothing about whose it is. */
const visit = z.uuid();

/**
 * What only a browser can tell about how Iuno is used. Each event has a fixed
 * name, what it is about, and at most a duration, so that there is no place for
 * an amount or a text. The first one about the same subject counts.
 */
export const CreateProductEventSchema = z.discriminatedUnion("name", [
  z.strictObject({ name: z.literal("app_started"), subjectId: visit }),
  z.strictObject({ name: z.literal("app_crashed"), subjectId: visit }),
  z.strictObject({
    name: z.literal("dashboard_shown"),
    subjectId: visit,
    /** From opening the page until its numbers were there. */
    durationMs: z.int().min(0).max(600_000),
  }),
  z.strictObject({
    name: z.literal("recommendation_opened"),
    /** The recommendation. */
    subjectId: z.uuid(),
  }),
]);
export type CreateProductEvent = z.infer<typeof CreateProductEventSchema>;

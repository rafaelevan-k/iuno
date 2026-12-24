import { z } from "zod";

/** Short names for facts, journal entries, and terms. */
export const ProofRefSchema = z.string().regex(/^[fjt][1-9]\d{0,2}$/);

const text = (max: number) => z.string().trim().min(1).max(max);
const refs = z.array(ProofRefSchema).max(12);
const statement = (max: number) => z.strictObject({ text: text(max), refs });
/** Whatever is said about the data needs proof. */
const provenStatement = z.strictObject({ text: text(400), refs: refs.min(1) });

/** What a model has to answer. Iuno adds what it knows itself: what was found, what is missing, and when to look again. */
export const AssistantOutputSchema = z.strictObject({
  /** With anything but `answer`, nothing else is read. */
  kind: z.enum(["answer", "recommendation", "out_of_scope"]),
  answer: statement(600),
  facts: z.array(provenStatement).max(6),
  inferences: z.array(provenStatement).max(5),
  assumptions: z.array(statement(400)).max(4),
  missing: z.array(text(300)).max(4),
  watchFor: z.array(statement(400)).max(4),
  followUps: z.array(text(200)).max(3),
});
export type AssistantOutput = z.infer<typeof AssistantOutputSchema>;

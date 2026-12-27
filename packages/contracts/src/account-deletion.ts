import { z } from "zod";

/** How long the user can change their mind. */
export const ACCOUNT_DELETION_GRACE_DAYS = 7;

export const AccountDeletionSchema = z.strictObject({
  /** Stays as the proof once everything is gone. Nothing links it to the user, so only they can say it was theirs. */
  id: z.uuid(),
  requestedAt: z.iso.datetime({ offset: true }),
  /** From then on everything is removed for good, within about an hour. Until that has happened it can be called off. */
  scheduledFor: z.iso.datetime({ offset: true }),
});
export type AccountDeletion = z.infer<typeof AccountDeletionSchema>;

export const CurrentAccountDeletionSchema = z.strictObject({
  deletion: AccountDeletionSchema.nullable(),
  /** The sign-in is too long ago to ask for a deletion. */
  needsSignIn: z.boolean(),
});
export type CurrentAccountDeletion = z.infer<typeof CurrentAccountDeletionSchema>;

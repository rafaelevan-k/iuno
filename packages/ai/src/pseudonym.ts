import { createHash } from "node:crypto";

/**
 * Tells a provider which requests come from the same person, and nothing else.
 * The ID of a user is random, so it cannot be found again by trying.
 */
export const pseudonymOf = (userId: string): string => createHash("sha256").update(`iuno-ai-user:${userId}`).digest("hex");

import { randomUUID } from "node:crypto";

import { and, eq, lte, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { idempotencyRecords } from "../schema/core.js";

/** Long enough for client retries; responses hold financial data. */
const RESPONSE_LIFETIME = sql`interval '24 hours'`;
/** After this a request that never finished, such as after a crash, may rerun. */
const CLAIM_LIFETIME = sql`interval '1 minute'`;

export type IdempotentRequest = {
  key: string;
  method: string;
  route: string;
  payloadHash: string;
};

export type StoredResponse = {
  status: number;
  headers: Record<string, string>;
  body: unknown;
};

export type IdempotencyClaim =
  | { state: "claimed"; claimId: string }
  | { state: "completed"; response: StoredResponse }
  | { state: "in_progress" }
  | { state: "mismatch" };

export class IdempotencyRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Reserves the key for this request or reports what already happened. */
  async claim(request: IdempotentRequest): Promise<IdempotencyClaim> {
    const claimId = randomUUID();
    const values = {
      ...request,
      id: claimId,
      status: "in_progress",
      responseStatus: null,
      responseHeaders: null,
      responseBody: null,
      createdAt: sql`now()`,
      expiresAt: sql`now() + ${CLAIM_LIFETIME}`,
    };
    // An expired record is replaced, and its new id locks out the old holder.
    const claimed = await this.db
      .insert(idempotencyRecords)
      .values({ ...values, userId: this.ownerUserId })
      .onConflictDoUpdate({
        target: [idempotencyRecords.userId, idempotencyRecords.key],
        set: values,
        setWhere: sql`${idempotencyRecords.expiresAt} <= now()`,
      })
      .returning({ id: idempotencyRecords.id });
    if (claimed.length === 1) return { state: "claimed", claimId };

    const [record] = await this.db
      .select()
      .from(idempotencyRecords)
      .where(
        and(
          eq(idempotencyRecords.userId, this.ownerUserId),
          eq(idempotencyRecords.key, request.key),
        ),
      )
      .limit(1);

    // The other request failed and released the key just now: a retry succeeds.
    if (record === undefined) return { state: "in_progress" };
    if (
      record.method !== request.method ||
      record.route !== request.route ||
      record.payloadHash !== request.payloadHash
    ) {
      return { state: "mismatch" };
    }
    if (record.responseStatus === null) return { state: "in_progress" };
    return {
      state: "completed",
      response: {
        status: record.responseStatus,
        headers: record.responseHeaders ?? {},
        body: record.responseBody ?? undefined,
      },
    };
  }

  async complete(claimId: string, response: StoredResponse): Promise<void> {
    await this.db
      .update(idempotencyRecords)
      .set({
        status: "completed",
        responseStatus: response.status,
        responseHeaders: response.headers,
        responseBody: response.body ?? null,
        expiresAt: sql`now() + ${RESPONSE_LIFETIME}`,
      })
      .where(eq(idempotencyRecords.id, claimId));
  }

  /** Frees the key of a request that changed nothing. */
  async release(claimId: string): Promise<void> {
    await this.db
      .delete(idempotencyRecords)
      .where(eq(idempotencyRecords.id, claimId));
  }
}

/** Deletes expired records of every user and returns how many there were. */
export async function deleteExpiredIdempotencyRecords(
  db: IunoDatabase,
): Promise<number> {
  const deleted = await db
    .delete(idempotencyRecords)
    .where(lte(idempotencyRecords.expiresAt, sql`now()`))
    .returning({ id: idempotencyRecords.id });
  return deleted.length;
}

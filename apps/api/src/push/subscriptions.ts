import { PROBLEM_CODES, type CreatePushSubscription, type PushSubscription, type PushSubscriptionList } from "@iuno/contracts";
import type { PushSubscriptionRepository, PushSubscriptionRow } from "@iuno/db";

import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";

const toPushSubscription = ({ id, endpoint, createdAt, lastSentAt }: PushSubscriptionRow): PushSubscription => ({
  id, endpoint, createdAt: createdAt.toISOString(), lastSentAt: lastSentAt?.toISOString() ?? null,
});

export class PushSubscriptionService {
  constructor(
    private readonly subscriptions: PushSubscriptionRepository,
    private readonly publicKey: string | undefined,
  ) {}

  async list(): Promise<PushSubscriptionList> {
    return { publicKey: this.publicKey ?? null, items: (await this.subscriptions.list()).map(toPushSubscription) };
  }

  async create({ endpoint, keys }: CreatePushSubscription, context: MutationContext): Promise<PushSubscription> {
    if (this.publicKey === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable, "Notifikasi ke perangkat belum disiapkan di server.");
    return toPushSubscription(await this.subscriptions.save({ endpoint, ...keys }, context));
  }

  /** Removing one that is gone already succeeds too. */
  async remove(id: string, context: MutationContext): Promise<void> {
    await this.subscriptions.remove(id, { ...context, actorType: "user" });
  }
}

export type PushSubscriptionOperations = Pick<PushSubscriptionService, "list" | "create" | "remove">;

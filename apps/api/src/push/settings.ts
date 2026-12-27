import { NotificationTypeSchema, type NotificationSettings, type ReplaceNotificationSettings } from "@iuno/contracts";
import type { NotificationSettingsRepository, NotificationSettingsRow } from "@iuno/db";
import { DEFAULT_QUIET_HOURS } from "@iuno/domain/notifications";

import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";

/** Off for every type that the user did not turn on, also for one that is new. */
const choicesOf = (stored: Record<string, boolean> = {}) =>
  Object.fromEntries(NotificationTypeSchema.options.map((type) => [type, stored[type] === true])) as NotificationSettings["push"];

export function toNotificationSettings(row: NotificationSettingsRow | undefined): NotificationSettings {
  if (row === undefined) return { version: 0, push: choicesOf(), quietHours: DEFAULT_QUIET_HOURS, updatedAt: null };
  const { version, push, quietStart, quietEnd, updatedAt } = row;
  return { version, push: choicesOf(push), quietHours: quietStart === null || quietEnd === null ? null : { start: quietStart, end: quietEnd }, updatedAt: updatedAt.toISOString() };
}

export class NotificationSettingsService {
  constructor(private readonly settings: NotificationSettingsRepository) {}

  async get(): Promise<NotificationSettings> {
    return toNotificationSettings(await this.settings.get());
  }

  async replace({ push, quietHours }: ReplaceNotificationSettings, context: MutationContext): Promise<NotificationSettings> {
    return this.settings.withSettingsTransaction(context, async (settings) => {
      assertIfMatch(context.ifMatch, toNotificationSettings(await settings.get()));
      return toNotificationSettings(await settings.save({ push, quietStart: quietHours?.start ?? null, quietEnd: quietHours?.end ?? null }));
    });
  }
}

export type NotificationSettingsOperations = Pick<NotificationSettingsService, "get" | "replace">;

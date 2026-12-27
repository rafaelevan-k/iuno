import { PROBLEM_CODES, type Notification, type NotificationPage, type NotificationQuery, type ReadNotifications, type UnreadNotifications } from "@iuno/contracts";
import type { NotificationPosition, NotificationRepository, NotificationRow } from "@iuno/db";
import { z } from "zod";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";

const toNotification = ({ id, type, title, message, instrumentId, createdAt, readAt }: NotificationRow): Notification => ({
  id, type: type as Notification["type"], title, message, instrumentId, createdAt: createdAt.toISOString(), readAt: readAt?.toISOString() ?? null,
});

const PositionSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);

function readCursor(cursor: string): NotificationPosition {
  const position = PositionSchema.safeParse(decodeCursor(cursor));
  if (!position.success) throw new ApiError(PROBLEM_CODES.invalidCursor);
  const [createdAt, id] = position.data;
  return { createdAt: new Date(createdAt), id };
}

export class NotificationService {
  constructor(private readonly notifications: NotificationRepository) {}

  async list({ status, cursor, limit }: NotificationQuery): Promise<NotificationPage> {
    // One more than asked for tells whether another page follows.
    const rows = await this.notifications.list({ unreadOnly: status === "unread", after: cursor === undefined ? undefined : readCursor(cursor), limit: limit + 1 });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map(toNotification),
      pageInfo: { nextCursor: last === undefined ? null : encodeCursor([last.createdAt.toISOString(), last.id]), hasNextPage: last !== undefined },
      unreadCount: await this.notifications.countUnread(),
    };
  }

  async get(id: string): Promise<Notification> {
    const notification = await this.notifications.get(id);
    if (notification === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Notifikasi ini tidak ditemukan.");
    return toNotification(notification);
  }

  async markRead(input: ReadNotifications): Promise<UnreadNotifications> {
    await this.notifications.markRead("ids" in input ? input : { through: new Date(input.through) });
    return { unreadCount: await this.notifications.countUnread() };
  }
}

export type NotificationOperations = Pick<NotificationService, "list" | "get" | "markRead">;

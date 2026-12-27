import type { Notification, NotificationType } from "@iuno/contracts";
import { behaviorTab } from "./behavior-address";

/** Opens what a notification is about. Devices only know its ID. */
export const notificationPage = (id: string) => `/notifications/${id}`;
export const NOTIFICATION_SETTINGS_PAGE = "/settings/notifications";
export const WATCHLIST_PAGE = "/explore?tab=watchlist";

/** Where everything of this type is listed. */
export const listOf = (type: NotificationType) => type === "decision_review_due" ? behaviorTab("reviews") : WATCHLIST_PAGE;

/** What a notification is about. */
export const sourceOf = ({ type, instrumentId }: Pick<Notification, "type" | "instrumentId">) =>
  type === "decision_review_due" || instrumentId === null ? listOf(type) : `/explore/${instrumentId}`;

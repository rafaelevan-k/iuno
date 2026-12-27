import { AccountDeletionSchema, type AccountDeletion } from "@iuno/contracts";

/** For the page after the last one: every session has ended by then, so the API does not tell it any more. */
export const DELETION_PLANNED_PAGE = "/account-deletion";

const PLACE = "iuno-planned-deletion";

/** Only for this tab, and only until it is closed. */
export function rememberDeletion(deletion: AccountDeletion) {
  try {
    window.sessionStorage.setItem(PLACE, JSON.stringify(deletion));
  } catch {
    // The page then leaves the day and the number out.
  }
}

export function readRememberedDeletion(): AccountDeletion | null {
  try {
    return AccountDeletionSchema.safeParse(JSON.parse(window.sessionStorage.getItem(PLACE) ?? "null")).data ?? null;
  } catch {
    return null;
  }
}

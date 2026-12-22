/**
 * Loads a page from scratch. Used when the session starts or ends, so nothing
 * from the earlier session stays in memory or in the back button's history.
 */
export function leaveFor(path: string) {
  window.location.replace(path);
}

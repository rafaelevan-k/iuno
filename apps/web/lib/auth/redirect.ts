export const HOME = "/dashboard";

/** The page to open after signing in. Anything but a page of this app becomes the dashboard. */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return HOME;
  const base = "http://iuno.invalid";
  // The browser's own parser, because it also reads "/\host" and "/<tab>/host" as another site.
  if (!URL.canParse(value, base)) return HOME;
  const { origin, pathname, search, hash } = new URL(value, base);
  // "/.//host" is on our origin here, but its path alone would leave it.
  if (origin !== base || pathname.startsWith("//") || /^\/(login|api)(\/|$)/.test(pathname)) return HOME;
  return pathname + search + hash;
}

/** `expired` and `again` explain why the user has to sign in once more. */
export function loginPath(next: string = HOME, { expired = false, again = false } = {}): string {
  return `/login?${new URLSearchParams({ next: safeNext(next), ...(expired ? { expired: "1" } : again ? { again: "1" } : {}) })}`;
}

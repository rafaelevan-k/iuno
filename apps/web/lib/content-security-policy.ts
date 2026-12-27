/**
 * What a page of Iuno may load and run. `next.config.ts`, `proxy.ts` and `scripts/secure-pages.mjs` share it; the last
 * one runs without a bundler, so nothing is imported here.
 *
 * A script inside a page only runs when the page names it:
 * - a page written while building is the same for everybody, so it names its scripts by their hash;
 * - a page rendered on request gets a nonce that nobody can guess.
 */

/** For every answer, also one without a page. A `<meta>` cannot say who may put the page in a frame. */
export const FRAME_POLICY = "frame-ancestors 'none'";

/** `scripts` are the hashes or the nonce, without quotes. */
export function contentSecurityPolicy(scripts: readonly string[], sentryDsn: string | undefined): string {
  return Object.entries({
    "default-src": ["'self'"],
    "script-src": ["'self'", ...scripts.map((script) => `'${script}'`)],
    // React writes `style` attributes into the HTML, and the dialogs and messages bring their own `<style>`.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "connect-src": ["'self'", ...(sentryDsn ? [new URL(sentryDsn).origin] : [])],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
  }).map(([directive, sources]) => `${directive} ${sources.join(" ")}`).join("; ");
}

/** Pages with an ID in their address stand below these. */
const PARENTS = ["/behavior/reviews", "/explore", "/notifications", "/recommendations", "/recommendations/requests", "/sync/conflicts"];
/** These stand there too, and are written while building. `secure-pages.mjs` stops the build when one is missing. */
const PRERENDERED = ["/explore/compare", "/explore/import", "/recommendations/new", "/recommendations/offline"];

export const isRenderedOnRequest = (pathname: string) =>
  pathname === "/login" || (PARENTS.includes(pathname.slice(0, pathname.lastIndexOf("/"))) && !PRERENDERED.includes(pathname));

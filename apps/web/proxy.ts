import { NextResponse, type NextRequest } from "next/server";
import { loginPath } from "@/lib/auth/redirect";
import { contentSecurityPolicy, FRAME_POLICY, isRenderedOnRequest } from "@/lib/content-security-policy";

/** The API adds the prefix over HTTPS. */
const SESSION_COOKIES = ["iuno.session_token", "__Secure-iuno.session_token"];

/** Next.js takes the nonce from the policy in the request, and gives it to every script it writes. */
function goOn(request: NextRequest) {
  // `next dev` evaluates code and changes the page while it is open.
  if (!isRenderedOnRequest(request.nextUrl.pathname) || process.env.NODE_ENV === "development") return NextResponse.next();
  const policy = contentSecurityPolicy([`nonce-${btoa(crypto.randomUUID())}`], process.env.SENTRY_DSN);
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", `${policy}; ${FRAME_POLICY}`);
  return response;
}

/**
 * Tells the API who is visiting, because it only sees the web app where the two run apart, as on Vercel. The secret
 * proves that this comes from here; see `apps/api/src/http/security.ts`. On one computer neither is needed.
 */
function askApi(request: NextRequest) {
  const secret = process.env.IUNO_PROXY_SECRET;
  if (!secret) return NextResponse.next();
  const headers = new Headers(request.headers);
  // The last address was written by the proxy in front of this app; a browser can only add what comes before it.
  headers.set("X-Iuno-Visitor", request.headers.get("X-Forwarded-For")?.split(",").at(-1)?.trim() ?? "");
  headers.set("X-Iuno-Proxy-Secret", secret);
  return NextResponse.next({ request: { headers } });
}

/**
 * Sends visitors without a session cookie to the sign-in page. This only looks
 * whether the cookie exists: the API checks every request for data, and
 * `SessionGuard` handles a cookie that is no longer valid.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) return askApi(request);
  if (pathname === "/login" || SESSION_COOKIES.some((name) => request.cookies.has(name))) return goOn(request);
  return NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
}

// Next.js needs constants here. `proxy.test.ts` fails when a page is missing.
export const config = {
  matcher: [
    "/api/auth/:path*",
    "/api/v1/:path*",
    "/login",
    "/onboarding/:path*",
    "/assistant/:path*",
    "/behavior/:path*",
    "/dashboard/:path*",
    "/explore/:path*",
    "/goals/:path*",
    "/learn/:path*",
    "/notifications/:path*",
    "/portfolio/:path*",
    "/recommendations/:path*",
    "/settings/:path*",
    "/sync/:path*",
    "/system-health/:path*",
  ],
};

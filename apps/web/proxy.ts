import { NextResponse, type NextRequest } from "next/server";
import { loginPath } from "@/lib/auth/redirect";

/** The API adds the prefix over HTTPS. */
const SESSION_COOKIES = ["iuno.session_token", "__Secure-iuno.session_token"];

/**
 * Sends visitors without a session cookie to the sign-in page. This only looks
 * whether the cookie exists: the API checks every request for data, and
 * `SessionGuard` handles a cookie that is no longer valid.
 */
export function proxy(request: NextRequest) {
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  return NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
}

// Next.js needs constants here. `proxy.test.ts` fails when a page is missing.
export const config = {
  matcher: [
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

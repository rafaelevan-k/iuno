import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { FRAME_POLICY } from "./lib/content-security-policy";

// Read when the app is built or `next dev` starts, not on each request.
const API_URL = (process.env.IUNO_API_URL ?? "http://localhost:3001").replace(/\/$/, "");
if (process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview") {
  // It would be built, and then answer nobody.
  if (!API_URL.startsWith("https://")) throw new Error("IUNO_API_URL must be the HTTPS address of the API on Vercel");
  if ((process.env.IUNO_PROXY_SECRET ?? "").length < 32) throw new Error("IUNO_PROXY_SECRET must be the same as in the API on Vercel");
}

/** Changes when the contracts do, so a copy on a device in an older shape is not used. */
function shapeOfContracts() {
  const folder = path.join(process.cwd(), "../../packages/contracts/dist");
  const hash = createHash("sha256");
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".js")).sort()) hash.update(readFileSync(path.join(folder, file)));
  return hash.digest("hex").slice(0, 16);
}

/** What Iuno never asks a browser for. Passkeys and copying stay possible, on its own pages only. */
const PERMISSIONS = [
  ...["accelerometer", "autoplay", "camera", "display-capture", "encrypted-media", "geolocation", "gyroscope", "hid", "magnetometer", "microphone", "midi", "payment", "picture-in-picture", "screen-wake-lock", "serial", "usb", "xr-spatial-tracking"].map((feature) => `${feature}=()`),
  ...["clipboard-write", "fullscreen", "publickey-credentials-create", "publickey-credentials-get"].map((feature) => `${feature}=(self)`),
].join(", ");

const SECURITY_HEADERS = {
  // `proxy.ts` replaces it with the whole policy where a page is rendered on request.
  "Content-Security-Policy": FRAME_POLICY,
  // Browsers ignore it over HTTP, so it changes nothing on a computer where Iuno is built.
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "Permissions-Policy": PERMISSIONS,
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

const RELEASE = process.env.IUNO_RELEASE ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: async () => [
    // The API sets its own.
    { source: "/((?!api/).*)", headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })) },
    // Tells after a release whether the new version is the one that answers. The API says it at `/v1/health`.
    ...(RELEASE ? [{ source: "/login", headers: [{ key: "X-Iuno-Release", value: RELEASE }] }] : []),
  ],
  // Everybody who opens Iuno can read these.
  env: {
    CONTRACTS_SHAPE: shapeOfContracts(),
    SENTRY_DSN: process.env.SENTRY_DSN ?? "",
    IUNO_ENVIRONMENT: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    IUNO_RELEASE: RELEASE,
  },
  // Browsers only talk to this origin, so the session cookie is first-party.
  rewrites: async () => [
    { source: "/api/auth/:path*", destination: `${API_URL}/api/auth/:path*` },
    { source: "/api/v1/:path*", destination: `${API_URL}/v1/:path*` },
  ],
};

export default nextConfig;

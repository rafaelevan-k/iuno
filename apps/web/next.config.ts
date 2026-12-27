import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Read when the app is built or `next dev` starts, not on each request.
const API_URL = (process.env.IUNO_API_URL ?? "http://localhost:3001").replace(/\/$/, "");

/** Changes when the contracts do, so a copy on a device in an older shape is not used. */
function shapeOfContracts() {
  const folder = path.join(process.cwd(), "../../packages/contracts/dist");
  const hash = createHash("sha256");
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".js")).sort()) hash.update(readFileSync(path.join(folder, file)));
  return hash.digest("hex").slice(0, 16);
}

const nextConfig: NextConfig = {
  // Everybody who opens Iuno can read these.
  env: {
    CONTRACTS_SHAPE: shapeOfContracts(),
    SENTRY_DSN: process.env.SENTRY_DSN ?? "",
    IUNO_ENVIRONMENT: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    IUNO_RELEASE: process.env.IUNO_RELEASE ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  },
  // Browsers only talk to this origin, so the session cookie is first-party.
  rewrites: async () => [
    { source: "/api/auth/:path*", destination: `${API_URL}/api/auth/:path*` },
    { source: "/api/v1/:path*", destination: `${API_URL}/v1/:path*` },
  ],
};

export default nextConfig;

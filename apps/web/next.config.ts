import type { NextConfig } from "next";

// Read when the app is built or `next dev` starts, not on each request.
const API_URL = (process.env.IUNO_API_URL ?? "http://localhost:3001").replace(/\/$/, "");

const nextConfig: NextConfig = {
  // Browsers only talk to this origin, so the session cookie is first-party.
  rewrites: async () => [
    { source: "/api/auth/:path*", destination: `${API_URL}/api/auth/:path*` },
    { source: "/api/v1/:path*", destination: `${API_URL}/v1/:path*` },
  ],
};

export default nextConfig;

import { readdirSync } from "node:fs";
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "./next.config";
import { config, proxy } from "./proxy";

const visit = (path: string, cookie?: string) => proxy(new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : {}));
const matches = (url: string) => doesProxyMatch({ config, nextConfig, url });

const productPages = readdirSync("app/(product)", { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map(({ name }) => `/${name}`);

describe("proxy", () => {
  it("finds the product pages", () => {
    expect(productPages).toEqual(expect.arrayContaining(["/dashboard", "/portfolio"]));
  });

  it.each([...productPages, "/onboarding"])("guards %s and everything below it", (path) => {
    expect(matches(path)).toBe(true);
    expect(matches(`${path}/detail`)).toBe(true);
  });

  it.each(["/", "/account-deletion", "/icon.svg", "/manifest.webmanifest", "/offline", "/sw.js", "/unknown"])("leaves %s alone", (path) => {
    expect(matches(path)).toBe(false);
  });

  it("asks a visitor to sign in and remembers the page", () => {
    const response = visit("/portfolio?add=transaction");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fportfolio%3Fadd%3Dtransaction");
  });

  it.each(["iuno.session_token=x", "__Secure-iuno.session_token=x"])("lets %s through", (cookie) => {
    expect(visit("/portfolio", cookie).headers.get("x-middleware-next")).toBe("1");
  });

  it("names the scripts of a page that is rendered on request, with another nonce each time", () => {
    const policies = ["/explore/8859f13a-4be4-4260-baae-d45f1b1ec37e", "/explore/8859f13a-4be4-4260-baae-d45f1b1ec37e", "/login"].map((path) => {
      const { headers } = visit(path, "iuno.session_token=x");
      const policy = headers.get("content-security-policy");
      expect(policy).toMatch(/script-src 'self' 'nonce-[\w=]{40,}';.*frame-ancestors 'none'$/);
      // Next.js reads the nonce from here.
      expect(policy).toContain(headers.get("x-middleware-request-content-security-policy"));
      return policy;
    });
    expect(new Set(policies).size).toBe(3);
  });

  it("leaves a page that was written while building alone: it names its own scripts", () => {
    expect(visit("/dashboard", "iuno.session_token=x").headers.get("content-security-policy")).toBeNull();
  });

  describe("in front of the API", () => {
    afterEach(() => vi.unstubAllEnvs());
    const ask = (headers: Record<string, string>) => proxy(new NextRequest("http://localhost:3000/api/v1/portfolio/summary", { headers })).headers;

    it.each(["/api/auth/get-session", "/api/v1/portfolio/summary"])("sees %s, which has its own checks", (path) => {
      expect(matches(path)).toBe(true);
      expect(visit(path).headers.get("x-middleware-next")).toBe("1");
    });

    it("says who is visiting, and proves that it is the web app", () => {
      vi.stubEnv("IUNO_PROXY_SECRET", "the secret");
      const headers = ask({ "X-Forwarded-For": "198.51.100.9, 203.0.113.7", "X-Iuno-Visitor": "198.51.100.9", "X-Iuno-Proxy-Secret": "a guess", "X-Request-Id": "kept" });
      expect(headers.get("x-middleware-request-x-iuno-visitor")).toBe("203.0.113.7");
      expect(headers.get("x-middleware-request-x-iuno-proxy-secret")).toBe("the secret");
      expect(headers.get("x-middleware-request-x-request-id")).toBe("kept");
    });

    it("adds nothing where the API runs next to it", () => {
      expect([...ask({ "X-Forwarded-For": "203.0.113.7" }).keys()]).toEqual(["x-middleware-next"]);
    });
  });

  it("lets a visitor sign in", () => {
    expect(visit("/login").headers.get("x-middleware-next")).toBe("1");
  });
});

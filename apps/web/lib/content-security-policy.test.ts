import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";
import { contentSecurityPolicy, isRenderedOnRequest } from "./content-security-policy";

const directives = (policy: string) => Object.fromEntries(policy.split("; ").map((directive) => { const [name, ...sources] = directive.split(" "); return [name, sources]; }));

describe("the policy", () => {
  it("runs only the files of Iuno and the scripts that are named", () => {
    const { "script-src": scripts, "default-src": others, "object-src": objects, "base-uri": base } = directives(contentSecurityPolicy(["sha256-abc="], undefined));
    expect(scripts).toEqual(["'self'", "'sha256-abc='"]);
    expect([others, objects, base]).toEqual([["'self'"], ["'none'"], ["'none'"]]);
  });

  it("sends data to nobody else, except errors to Sentry when that is set up", () => {
    expect(directives(contentSecurityPolicy([], ""))["connect-src"]).toEqual(["'self'"]);
    expect(directives(contentSecurityPolicy([], "https://key@o1.ingest.de.sentry.io/2"))["connect-src"]).toEqual(["'self'", "https://o1.ingest.de.sentry.io"]);
  });
});

/** "/explore/[id]" for `app/(product)/explore/[id]/page.tsx`. */
const pages = readdirSync("app", { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)page\.tsx$/.test(file)).map((file) => `/${file.replace(/\/?page\.tsx$/, "")}`.replace(/\/\([^)]+\)/g, "") || "/");

it("knows which pages are rendered on request", () => {
  expect(pages).toEqual(expect.arrayContaining(["/", "/dashboard", "/explore/[id]"]));
  expect(pages.filter((page) => isRenderedOnRequest(page.replace("[id]", crypto.randomUUID()))).toSorted()).toEqual(["/login", ...pages.filter((page) => page.includes("["))].toSorted());
  // Also what is no ID gets a page, which says that there is nothing.
  expect(isRenderedOnRequest("/explore/no-such-id")).toBe(true);
});

it("adds the headers to every page and file, and leaves the API's own alone", async () => {
  const [rule, ...others] = await nextConfig.headers!();
  expect(others).toEqual([]);
  const matches = (path: string) => new RegExp(`^${rule!.source}$`).test(path);
  expect(["/", "/dashboard", "/explore/1", "/sw.js", "/_next/static/a.js"].filter(matches)).toHaveLength(5);
  expect(["/api/v1/goals", "/api/auth/get-session"].filter(matches)).toEqual([]);
  const headers = Object.fromEntries(rule!.headers.map(({ key, value }) => [key, value]));
  expect(headers).toMatchObject({ "Content-Security-Policy": "frame-ancestors 'none'", "Strict-Transport-Security": expect.stringMatching(/^max-age=\d{8}/), "X-Content-Type-Options": "nosniff" });
  expect(headers["Permissions-Policy"]).toMatch(/camera=\(\).*publickey-credentials-get=\(self\)/);
});

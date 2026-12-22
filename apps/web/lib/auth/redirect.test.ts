import { describe, expect, it } from "vitest";
import { loginPath, safeNext } from "./redirect";

describe("safeNext", () => {
  it.each(["/portfolio", "/portfolio?add=transaction#top", "/recommendations/1", "/loginhistory"])("keeps %s", (path) => {
    expect(safeNext(path)).toBe(path);
  });

  it.each([
    undefined, null, "", ["/portfolio"], "portfolio", "https://evil.example", "//evil.example", "///evil.example", "/\\evil.example",
    "\\/evil.example", "/\t/evil.example", "/\n/evil.example", "/.//evil.example", "/x/..//evil.example", "javascript:alert(1)",
    "/login", "/login?next=/login", "/x/../login", "/api/auth/sign-out",
  ])("replaces %j with the dashboard", (value) => {
    expect(safeNext(value)).toBe("/dashboard");
  });

  it("never leaves this site, however the browser reads it", () => {
    for (const prefix of ["/", "//", "/\\", "/./", "/.//", "/%2F/", "/x/..//", "/\t/", " /"]) {
      expect(new URL(safeNext(`${prefix}evil.example`), "https://iuno.example").origin).toBe("https://iuno.example");
    }
  });
});

describe("loginPath", () => {
  it("carries the page and the reason", () => {
    expect(loginPath()).toBe("/login?next=%2Fdashboard");
    expect(loginPath("/portfolio?add=transaction", { expired: true })).toBe("/login?next=%2Fportfolio%3Fadd%3Dtransaction&expired=1");
    expect(loginPath("//evil.example")).toBe("/login?next=%2Fdashboard");
  });
});

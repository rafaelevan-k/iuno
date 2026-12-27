import { readApiConfig } from "@iuno/config";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { WEB_ORIGIN } from "../testing/browser.js";

const SECRET = "a secret that only the web app knows";

/** The API behind a proxy that writes down who called it: the web app, or somebody else. */
function start({ secret = SECRET }: { secret?: string } = {}) {
  const app = createApp({
    config: readApiConfig({ REQUEST_LOGGING: "false", TRUST_PROXY: "1", RATE_LIMIT_AUTH_MAX: "2", IUNO_PROXY_SECRET: secret }),
    auth: { handler: async () => new Response("{}") },
  });
  return async (headers: Record<string, string>, from = "203.0.113.1") => {
    const { status } = await request(app).post("/api/auth/sign-in/email").set({ Origin: WEB_ORIGIN, ...headers, "X-Forwarded-For": from });
    return status;
  };
}
const through = (visitor: string, secret = SECRET) => ({ "X-Iuno-Visitor": visitor, "X-Iuno-Proxy-Secret": secret });

describe("the address of a visitor", () => {
  it("comes from the web app, so a stranger cannot use up the sign-in attempts of the owner", async () => {
    const signIn = start();
    const [stranger, owner] = [through("198.51.100.1"), through("2001:db8::1")];
    expect([await signIn(stranger), await signIn(stranger), await signIn(stranger)]).toEqual([200, 200, 429]);
    expect(await signIn(owner)).toBe(200);
  });

  it("is not believed from anybody else", async () => {
    const signIn = start();
    const attempts = [{}, through("198.51.100.1", "a guess"), through("198.51.100.2", ""), { "X-Iuno-Visitor": "198.51.100.3" }];
    const statuses: number[] = [];
    for (const headers of attempts) statuses.push(await signIn(headers));
    expect(statuses).toEqual([200, 200, 429, 429]);
  });

  it("has to be an address", async () => {
    const signIn = start();
    const statuses: number[] = [];
    for (const visitor of ["", "unknown", "198.51.100.1, 198.51.100.2"]) statuses.push(await signIn(through(visitor)));
    expect(statuses).toEqual([200, 200, 429]);
  });
});

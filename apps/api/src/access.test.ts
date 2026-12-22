import { readApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import express, { type Express } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "./app.js";
import { errorHandler } from "./http/errors.js";
import { identifyUser, requireRecentAuth } from "./http/session.js";
import type { UserServices } from "./http/user-services.js";
import { signedInAs, WEB_ORIGIN } from "./testing/browser.js";

const config = readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" });
const LEDGER = "/v1/portfolio/transactions";

/** Adding a route here opens it to everyone. Sign-in checks its own requests. */
const PUBLIC = ["GET /v1", "GET /v1/health", "GET /v1/ready", "GET /v1/sign-in-options", "ALL /api/auth/x"];
const MOUNTS = ["/v1"];

type Layer = {
  slash: boolean;
  path?: string;
  match: (path: string) => boolean;
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
};

/** Every registered route as "METHOD /path", with parameters filled in. */
function listRoutes(stack: Layer[], prefix = ""): string[] {
  return stack.flatMap((layer) => {
    if (layer.route) {
      const path = layer.route.path
        .replace(/:\w+/g, "8859f13a-4be4-4260-baae-d45f1b1ec37e")
        .replace(/\*\w+/g, "x");
      return Object.keys(layer.route.methods).map((method) =>
        `${method === "_all" ? "ALL" : method.toUpperCase()} ${prefix}${path === "/" && prefix ? "" : path}`);
    }
    if (layer.handle.stack === undefined) return [];
    const mount = layer.slash ? "" : MOUNTS.find((path) => layer.match(path) && layer.path === path);
    if (mount === undefined) throw new Error("A router is mounted on a path this test does not know: add it to MOUNTS");
    return listRoutes(layer.handle.stack, prefix + mount);
  });
}

describe("access without a session", () => {
  const createUserServices = vi.fn();
  const app = createApp({ config, authenticate: async () => undefined, createUserServices });
  const routes = listRoutes((app as Express & { router: { stack: Layer[] } }).router.stack);

  it("finds the registered routes", () => {
    expect(routes).toEqual(expect.arrayContaining([...PUBLIC, "GET /v1/portfolio/summary", `POST ${LEDGER}`]));
    expect(routes.length).toBeGreaterThanOrEqual(12);
  });

  it.each(routes.filter((route) => !PUBLIC.includes(route)))("refuses %s", async (route) => {
    const [method = "", path = ""] = route.split(" ");
    const response = await request(app)[method.toLowerCase() as "get"](path).set("Origin", WEB_ORIGIN).expect(401);
    expect(response.body.code).toBe(PROBLEM_CODES.authenticationRequired);
    expect(createUserServices).not.toHaveBeenCalled();
  });

  it("refuses an unknown path the same way, before reading its body", async () => {
    await request(app).get("/v1/missing").expect(401);
    await request(app).post("/v1/missing").set("Origin", WEB_ORIGIN)
      .set("Content-Type", "application/json").send('{"invalid"').expect(401);
  });

  it("opens nothing when sign-in is not configured", async () => {
    const unconfigured = createApp({ config, createUserServices });
    await request(unconfigured).get("/v1/portfolio/summary").expect(503);
    expect(createUserServices).not.toHaveBeenCalled();
  });
});

describe("changes sent from another site", () => {
  const voidTransaction = vi.fn(async () => undefined);
  const services = {
    portfolio: { voidTransaction, getSummary: async () => ({}) },
    idempotencyStore: { claim: async () => ({ state: "claimed", claimId: "1" }), complete: async () => undefined, release: async () => undefined },
  } as unknown as UserServices;
  const app = createApp({ config, authenticate: signedInAs("user"), createUserServices: () => services });
  const remove = (headers: Record<string, string>) =>
    request(app).delete(`${LEDGER}/8859f13a-4be4-4260-baae-d45f1b1ec37e`)
      .set("Idempotency-Key", "0f0c6d3e-3f0b-4b55-a5a4-3b9f3f1f7c21").set(headers);

  it.each([
    ["no origin at all", {}],
    ["another origin", { Origin: "https://untrusted.example" }],
    ["a hidden origin", { Origin: "null" }],
    ["another origin that claims to be the same", { Origin: "https://untrusted.example", "Sec-Fetch-Site": "same-origin" }],
    ["another site", { "Sec-Fetch-Site": "cross-site" }],
    ["a sibling subdomain", { "Sec-Fetch-Site": "same-site" }],
  ])("refuses %s", async (_name, headers) => {
    const response = await remove(headers).expect(403);
    expect(response.body.code).toBe(PROBLEM_CODES.corsOriginDenied);
    expect(voidTransaction).not.toHaveBeenCalled();
  });

  it("accepts our own web app and leaves reading alone", async () => {
    await remove({ Origin: WEB_ORIGIN }).expect(204);
    await remove({ "Sec-Fetch-Site": "same-origin" }).expect(204);
    await request(app).get("/v1/portfolio/summary").expect(200);
  });
});

describe("requireRecentAuth", () => {
  it.each([[9, 200], [11, 403]])("answers a sign-in from %i minutes ago with %i", async (minutes, status) => {
    const app = express();
    app.post("/export", identifyUser(signedInAs("user", new Date(Date.now() - minutes * 60_000))), requireRecentAuth,
      (_request, response) => { response.json({}); });
    app.use(errorHandler);
    const response = await request(app).post("/export").expect(status);
    if (status === 403) expect(response.body.code).toBe(PROBLEM_CODES.reauthenticationRequired);
  });
});

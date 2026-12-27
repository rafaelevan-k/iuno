import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import tls from "node:tls";
import { parseArgs } from "node:util";

import { createClient, createQStashStub, createUpstashStub, createVapidPrivateKey, fillAccount, OWNER, SMALL } from "@iuno/api/testing/release";
import { createTestDatabaseServer } from "@iuno/db/testing/server";

import { checkRelease, report, type Result } from "./checks.js";
import { startEdge } from "./edge.js";

/** A release on this computer: both builds with the settings of production, everything around them as Vercel has it, and the smoke test. */
const REPOSITORY = path.resolve(import.meta.dirname, "../../..");
const { values } = parseArgs({ options: { api: { type: "string" }, web: { type: "string" } } });
if ((values.api === undefined) !== (values.web === undefined)) throw new Error("Usage: pnpm release:rehearse [--api folder --web folder], with the folders in which both were built already");

const PORTS = { web: 3443, api: 3444, apiForWeb: 3445, webApp: 3446, apiFunction: 3447 };
const web = `https://localhost:${PORTS.web}`;
const api = `https://localhost:${PORTS.api}`;
// Those of the documentation, see RFC 5737: a visitor, and the function that runs the web app.
const [VISITOR, WEB_FUNCTION] = ["203.0.113.7", "198.51.100.20"];

const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPOSITORY, encoding: "utf8" }).trim();

const secret = () => randomBytes(32).toString("base64url");
const proxySecret = secret();
const signingKey = secret();
const folder = mkdtempSync(path.join(tmpdir(), "iuno-release-"));
const closing: (() => unknown)[] = [() => rmSync(folder, { recursive: true, force: true })];

function start(command: string, options: string[], cwd: string, env: Record<string, string>): ChildProcess {
  const child = spawn(command, options, { cwd, stdio: ["ignore", "inherit", "inherit"], env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_EXTRA_CA_CERTS: path.join(folder, "cert.pem"), ...env } });
  closing.push(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill();
    await once(child, "exit");
  });
  return child;
}
async function untilItAnswers(url: string, child: ChildProcess) {
  for (let tries = 0; tries < 300; tries += 1) {
    if (child.exitCode !== null) throw new Error(`${child.spawnargs.join(" ")} stopped with ${child.exitCode}`);
    if (await fetch(url).then(({ ok }) => ok, () => false)) return;
    await wait(200);
  }
  throw new Error(`${url} does not answer`);
}

try {
  if (values.api === undefined) {
    execFileSync("pnpm", ["turbo", "run", "build", "--filter=@iuno/api", "--filter=@iuno/web", "--output-logs=errors-only"], {
      cwd: REPOSITORY, stdio: "inherit", env: { ...process.env, VERCEL_ENV: "production", IUNO_RELEASE: commit, IUNO_API_URL: `https://localhost:${PORTS.apiForWeb}`, IUNO_PROXY_SECRET: proxySecret },
    });
  }
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", "key.pem", "-out", "cert.pem"], { cwd: folder, stdio: "ignore" });
  const certificate = { cert: readFileSync(path.join(folder, "cert.pem"), "utf8"), key: readFileSync(path.join(folder, "key.pem"), "utf8") };
  // The types are those of an older Node.js.
  const { getCACertificates, setDefaultCACertificates } = tls as unknown as { getCACertificates: () => string[]; setDefaultCACertificates: (certificates: string[]) => void };
  setDefaultCACertificates([...getCACertificates(), certificate.cert]);

  const database = await createTestDatabaseServer();
  closing.push(database.close);
  const redis = await createUpstashStub();
  closing.push(redis.close);
  const qstash = await createQStashStub({ signingKey });
  closing.push(qstash.close);

  const apiFunction = start(process.execPath, [path.join(import.meta.dirname, "serve-function.ts"), path.resolve(values.api ?? REPOSITORY, "apps/api/index.js"), String(PORTS.apiFunction)], folder, {
    VERCEL_ENV: "production", IUNO_RELEASE: commit, NODEJS_HELPERS: "0", TRUST_PROXY: "1", LOG_LEVEL: "warn",
    DATABASE_API_URL: database.connectionStringOf("iuno_api"), DATABASE_WORKER_URL: database.connectionStringOf("iuno_worker"), PRODUCTION_DATABASE_REF: "127.0.0.1",
    CORS_ALLOWED_ORIGINS: web, BETTER_AUTH_URL: web, BETTER_AUTH_SECRET: secret(), IUNO_OWNER_EMAIL: OWNER.email, IUNO_PROXY_SECRET: proxySecret,
    JOURNAL_ENCRYPTION_KEYS: `1:${secret()}`, VAPID_PRIVATE_KEY: createVapidPrivateKey(), VAPID_SUBJECT: "https://example.com",
    UPSTASH_REDIS_REST_URL: redis.url, UPSTASH_REDIS_REST_TOKEN: redis.token,
    JOB_DRIVER: "qstash", JOB_WORKER_URL: api, QSTASH_URL: qstash.url, QSTASH_TOKEN: qstash.token, QSTASH_CURRENT_SIGNING_KEY: signingKey, QSTASH_NEXT_SIGNING_KEY: secret(),
  });
  const webApp = start(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(PORTS.webApp), "--hostname", "127.0.0.1"], path.resolve(values.web ?? REPOSITORY, "apps/web"), { IUNO_PROXY_SECRET: proxySecret });
  for (const [port, target, visitor] of [[PORTS.web, PORTS.webApp, VISITOR], [PORTS.api, PORTS.apiFunction, VISITOR], [PORTS.apiForWeb, PORTS.apiFunction, WEB_FUNCTION]] as const) {
    closing.push((await startEdge({ port, target, visitor, certificate })).close);
  }
  await untilItAnswers(`${api}/v1/ready`, apiFunction);
  await untilItAnswers(`${web}/api/v1/health`, webApp);

  const results = await checkRelease({ web, api, commit: values.web === undefined ? commit : undefined });

  // What a smoke test leaves alone in production, because it makes an account and data.
  const { call, cookieHeader } = createClient(web, { origin: web, pathOf: (route) => route.replace(/^\/v1\//, "/api/v1/") });
  const furtherChecks: Record<string, () => Promise<string | null>> = {
    "The owner signs up and uses Iuno, and QStash starts what runs in the background": async () => {
      await fillAccount(call, { owner: database.connect("iuno_owner"), worker: database.connect("iuno_worker") }, { ...SMALL, conversations: 0 });
      const [recommendation] = (await call("GET", "/v1/recommendations", { query: { limit: "1" } })).items;
      if (recommendation === undefined) return "There is no recommendation";
      return qstash.answers.length > 0 && qstash.answers.every((status) => status === 200) ? null : `The API answered the messages of QStash with ${qstash.answers.join(", ")}`;
    },
    "The session is a cookie of the web app alone, over HTTPS, and out of reach for scripts": async () => {
      const response = await fetch(`${web}/api/auth/sign-in/email`, { method: "POST", headers: { Origin: web, "Content-Type": "application/json" }, body: JSON.stringify(OWNER) });
      const cookie = response.headers.getSetCookie().find((line) => line.startsWith("__Secure-iuno.session_token=")) ?? "";
      const missing = ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"].filter((attribute) => !cookie.split("; ").includes(attribute));
      return missing.length > 0 ? `Signing in answered ${response.status}, and the cookie lacks ${missing.join(", ")}` : cookie.includes("Domain=") ? "Other addresses get the cookie as well" : null;
    },
    "Progress arrives while the work goes on": async () => {
      const release = qstash.hold();
      const reading = new AbortController();
      try {
        const job = await call("POST", "/v1/recommendation-requests", { body: { amount: "1000000", confirmedFreeCash: "5000000" } });
        const response = await fetch(`${web}/api/v1/recommendation-jobs/${job.id}/events`, { headers: { Cookie: cookieHeader(), Accept: "text/event-stream" }, signal: AbortSignal.any([reading.signal, AbortSignal.timeout(40_000)]) });
        if (!response.ok || response.body === null) return `The stream answered ${response.status}`;
        const chunks = response.body.pipeThrough(new TextDecoderStream()).getReader();
        const first = await Promise.race([chunks.read(), wait(5_000, null, { ref: false })]);
        if (first === null) return "Nothing arrives before the work is done, so something on the way collects the answer";
        release();
        let text = first.value ?? "";
        for (let next = await chunks.read(); !next.done; next = await chunks.read()) text += next.value;
        return text.includes(`"type":"completed"`) ? null : `The stream ended with ${text.slice(-200)}`;
      } finally {
        release();
        reading.abort();
      }
    },
    "The schedule of QStash is let in": async () => {
      const status = await qstash.deliver(`${api}/v1/jobs/tick`);
      return status === 200 ? null : `The API answered ${status}`;
    },
    "What one visitor asks for is not kept for another": async () => {
      await call("GET", "/v1/portfolio/summary");
      const { status } = await fetch(`${web}/api/v1/portfolio/summary`, { headers: { "X-Request-Id": randomUUID() } });
      return status === 401 ? null : `A visitor without a session got ${status}`;
    },
  };
  for (const [check, run] of Object.entries(furtherChecks)) {
    results.push({ check, problem: await run().catch((error: unknown) => error instanceof Error ? error.message : String(error)) } satisfies Result);
  }
  if (!report(results)) process.exitCode = 1;
} finally {
  for (const close of closing.reverse()) await close();
}

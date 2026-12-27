import { randomUUID } from "node:crypto";

/** Origins without a slash at the end. */
export type Release = { web: string; api: string; /** That should be the one that answers, as the ID of its commit. */ commit?: string | undefined };
/** `skipped` says why a check had nothing to look at. */
export type Result = { check: string; problem: string | null; skipped?: string };

/** Long enough for a function that has to start first. */
const PATIENCE_MS = 30_000;
const ask = (url: string, { headers = {}, ...options }: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  fetch(url, { redirect: "manual", signal: AbortSignal.timeout(PATIENCE_MS), headers, ...options });

function expect(holds: boolean, problem: string): asserts holds {
  if (!holds) throw new Error(problem);
}
async function answers(response: Response, status: number, what: string) {
  const text = await response.text();
  expect(response.status === status, `${what} answered ${response.status} instead of ${status}: ${text.slice(0, 200)}`);
  return text;
}

/** Whom the API counts this request for, as a hash. It differs as soon as the API sees another address. */
async function countedFor(url: string, headers: Record<string, string> = {}) {
  const policy = (await ask(url, { headers })).headers.get("RateLimit-Policy") ?? "";
  const [, visitor] = /pk=:([^:]+):/.exec(policy) ?? [];
  expect(visitor !== undefined, `${url} does not say whom it counts for`);
  return visitor;
}

const checks: Record<string, (release: Release) => Promise<void | { skipped: string }>> = {
  "The version that was released is the one that answers": async ({ web, api, commit }) => {
    if (commit === undefined) return { skipped: "no commit was given" };
    for (const [name, url] of [["web app", `${web}/login`], ["API", `${api}/v1/health`]] as const) {
      const running = (await ask(url)).headers.get("X-Iuno-Release");
      expect(running === commit, `The ${name} runs ${running ?? "an unknown version"}. After a rollback, a new release has to be promoted by hand`);
    }
  },
  "The sign-in page opens, and runs only its own scripts": async ({ web }) => {
    const response = await ask(`${web}/login`);
    const html = await answers(response, 200, "/login");
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    const [, nonce] = /script-src 'self' 'nonce-([^']+)'/.exec(policy) ?? [];
    expect(nonce !== undefined && html.includes(`nonce="${nonce}"`), "The page and its policy name different scripts");
    expect(policy.includes("frame-ancestors 'none'"), "Another site may show the page in a frame");
    expect(/max-age=\d{8}/.test(response.headers.get("Strict-Transport-Security") ?? ""), "HTTPS is not required from now on");
  },
  "A page with data asks a visitor to sign in": async ({ web }) => {
    const response = await ask(`${web}/dashboard`);
    await answers(response, 307, "/dashboard");
    const target = new URL(response.headers.get("Location") ?? "", web);
    expect(target.origin === web && target.pathname === "/login", `It leads to ${target.origin}${target.pathname}`);
  },
  "Iuno can be installed, and opens without a connection": async ({ web }) => {
    await answers(await ask(`${web}/manifest.webmanifest`), 200, "The manifest");
    const worker = await ask(`${web}/sw.js`);
    const script = await answers(worker, 200, "The service worker");
    expect((worker.headers.get("Content-Type") ?? "").includes("javascript") && script.includes("/_next/static/"), "The service worker does not know the files of this build");
    const page = await answers(await ask(`${web}/offline`), 200, "/offline");
    expect(page.includes(`http-equiv="Content-Security-Policy"`), "The page has no policy for its scripts");
  },
  "The web app reaches the API": async ({ web }) => {
    const traceId = randomUUID();
    const response = await ask(`${web}/api/v1/health`, { headers: { "X-Request-Id": traceId } });
    await answers(response, 200, "/api/v1/health");
    expect(response.headers.get("X-Request-Id") === traceId, "The trace of the browser got lost on the way");
  },
  "The API reaches the database": async ({ web }) => {
    await answers(await ask(`${web}/api/v1/ready`), 200, "/api/v1/ready");
  },
  "The API runs in Singapore": async ({ api }) => {
    // Such as "iad1::sin1::x7k2m": where the request came in, where the function ran, and its ID.
    const id = (await ask(`${api}/v1/health`)).headers.get("X-Vercel-Id");
    if (id === null) return { skipped: "this is not Vercel" };
    expect(id.split("::").slice(1, -1).includes("sin1"), `It ran in ${id}`);
  },
  "Data needs a session, and the secret of the web app stays inside": async ({ web }) => {
    const response = await ask(`${web}/api/v1/portfolio/summary`);
    await answers(response, 401, "/api/v1/portfolio/summary");
    const told = [...response.headers.keys()].filter((name) => /x-iuno|x-middleware-request/.test(name));
    expect(told.length === 0, `The browser is told ${told.join(", ")}`);
  },
  "A change that another site asks for is refused": async ({ web }) => {
    await answers(await ask(`${web}/api/v1/portfolio/transactions`, { method: "POST", body: "{}", headers: { Origin: "https://attacker.example", "Content-Type": "application/json", "Idempotency-Key": randomUUID() } }), 403, "A transaction from another site");
  },
  "Every visitor is counted alone, and nobody can pretend to be somebody else": async ({ web, api }) => {
    const [throughWeb, direct] = [`${web}/api/v1/portfolio/summary`, `${api}/v1/portfolio/summary`];
    const forged = { "X-Forwarded-For": "192.0.2.1", "X-Real-IP": "192.0.2.1", Forwarded: "for=192.0.2.1", "X-Iuno-Visitor": "192.0.2.1", "X-Iuno-Proxy-Secret": "a guess" };
    const visitor = await countedFor(direct);
    expect(await countedFor(throughWeb) === visitor, "The API does not see who visits the web app. Is IUNO_PROXY_SECRET the same in both projects?");
    expect(await countedFor(throughWeb, forged) === visitor, "The web app believes an address that a visitor made up");
    expect(await countedFor(direct, forged) === visitor, "The API believes an address that a visitor made up. Is TRUST_PROXY 1?");
  },
  "Signing in reads what was sent, and refuses a stranger": async ({ web }) => {
    const response = await ask(`${web}/api/auth/sign-in/email`, { method: "POST", body: JSON.stringify({ email: "smoke-test@example.com", password: randomUUID() }), headers: { Origin: web, "Content-Type": "application/json" } });
    await answers(response, 401, "Signing in as a stranger");
  },
  "Only QStash can start work": async ({ api }) => {
    for (const path of ["/v1/jobs/tick", "/v1/jobs/run"]) await answers(await ask(`${api}${path}`, { method: "POST" }), 401, `${path} without a signature`);
  },
};

/** Changes nothing: it only asks what anybody may ask, and fails one attempt to sign in. */
export async function checkRelease(release: Release): Promise<Result[]> {
  const results: Result[] = [];
  for (const [check, run] of Object.entries(checks)) {
    try {
      results.push({ check, problem: null, ...await run(release) });
    } catch (error) {
      results.push({ check, problem: error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` (${error.cause.message})` : ""}` : String(error) });
    }
  }
  return results;
}

/** Whether all is well. */
export function report(results: readonly Result[]): boolean {
  for (const { check, problem, skipped } of results) console.log(skipped !== undefined ? `- ${check} (not checked: ${skipped})` : problem === null ? `✓ ${check}` : `✗ ${check}\n    ${problem}`);
  return results.every(({ problem }) => problem === null);
}

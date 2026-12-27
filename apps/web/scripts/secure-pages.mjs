/**
 * Writes the content security policy into the pages that `next build` made, with the hash of each script inside them.
 * Runs before the service worker is built, which keeps these pages for when there is no connection.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { contentSecurityPolicy, isRenderedOnRequest } from "../lib/content-security-policy.ts";

const SERVER = fileURLToPath(new URL("../.next/server/", import.meta.url));
const readJson = async (name) => JSON.parse(await readFile(path.join(SERVER, "..", name), "utf8"));

/** Everything before it is still allowed, so it comes right after the encoding, which has to be first. */
const START = '<meta charSet="utf-8"/>';
const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g;

const { config: { env } } = await readJson("required-server-files.json");
const pages = (await readdir(SERVER, { recursive: true })).filter((name) => name.endsWith(".html"));
for (const name of pages) {
  const html = await readFile(path.join(SERVER, name), "utf8");
  // Next.js writes its last pages for errors by hand, with another spelling.
  const start = [START, '<meta charset="utf-8"/>'].find((tag) => html.includes(tag));
  if (start === undefined || html.indexOf("<script") !== -1 && html.indexOf("<script") < html.indexOf(start)) throw new Error(`${name} does not start in the way that is expected.`);
  const hashes = [...html.matchAll(INLINE_SCRIPT)].map(([, script]) => `sha256-${createHash("sha256").update(script).digest("base64")}`);
  await writeFile(path.join(SERVER, name), html.replace(start, () => `${start}<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy([...new Set(hashes)], env.SENTRY_DSN)}"/>`));
}

// The other pages get theirs from `proxy.ts`. A page with neither would be open, and one with both would not work.
const { routes: prerendered } = await readJson("prerender-manifest.json");
for (const [file, route] of Object.entries(await readJson("app-path-routes-manifest.json"))) {
  if (!file.endsWith("/page")) continue;
  if (isRenderedOnRequest(route) === route in prerendered) throw new Error(`Say in lib/content-security-policy.ts whether ${route} is rendered on request.`);
}
console.log(`Content security policy: ${pages.length} pages name their scripts.`);

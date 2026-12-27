/**
 * Stops the build when a page brings more JavaScript than it may. A phone has to run all of it before the page works,
 * so this is what makes the Dashboard slow again first. The numbers are what is sent: compressed, in KB.
 *
 * Over the limit? See what came along with `pnpm exec next analyze`, and load what the page does not need
 * right away with `import()`. Raise a limit only on purpose, and note why in `docs/web-performance.md`.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const LIMITS = { "/dashboard": 330, "/login": 275, "/": 220 };
const ANY_OTHER_PAGE = 385;

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const sizes = new Map();
async function sizeOf(chunk) {
  if (!sizes.has(chunk)) sizes.set(chunk, gzipSync(await readFile(at(chunk))).length / 1024);
  return sizes.get(chunk);
}

const pages = [];
for (const { route, firstLoadChunkPaths } of JSON.parse(await readFile(at(".next/diagnostics/route-bundle-stats.json"), "utf8"))) {
  const parts = await Promise.all(firstLoadChunkPaths.map(sizeOf));
  pages.push({ route, size: Math.round(parts.reduce((sum, part) => sum + part, 0)), limit: LIMITS[route] ?? ANY_OTHER_PAGE });
}
for (const route of Object.keys(LIMITS)) if (!pages.some((page) => page.route === route)) throw new Error(`No sizes for ${route}. Did Next.js change .next/diagnostics?`);

const tooBig = pages.filter(({ size, limit }) => size > limit);
if (tooBig.length > 0) {
  console.error(`More JavaScript than allowed:\n${tooBig.map(({ route, size, limit }) => `  ${route}: ${size} KB, at most ${limit} KB`).join("\n")}\nSee scripts/check-bundle-size.mjs.`);
  process.exit(1);
}
const largest = pages.reduce((most, page) => page.size > most.size ? page : most);
console.log(`JavaScript per page: ${pages.find(({ route }) => route === "/dashboard").size} KB for the Dashboard, at most ${largest.size} KB (${largest.route}).`);

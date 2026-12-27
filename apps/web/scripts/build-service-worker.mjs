/** Writes `public/sw.js`: the service worker with the list of what this build consists of. Runs after `next build`. */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const version = (await readFile(at(".next/BUILD_ID"), "utf8")).trim();

const assets = (await readdir(at(".next/static"), { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && !entry.name.endsWith(".map"))
  .map((entry) => `/_next/static${entry.parentPath.slice(at(".next/static").length)}/${entry.name}`.replaceAll("\\", "/"))
  .sort();

// Pages that Next.js wrote as HTML hold nothing personal. The ones that start with "_" are for errors,
// and the front page changes with who looks at it.
const { routes } = JSON.parse(await readFile(at(".next/prerender-manifest.json"), "utf8"));
const pages = Object.keys(routes)
  .filter((route) => route !== "/" && !route.startsWith("/_") && existsSync(at(`.next/server/app${route}.html`)))
  .sort();

// If Next.js ever arranges its files in another way, the build has to fail, not the app without a connection.
for (const page of ["/offline", "/recommendations/offline", "/dashboard", "/portfolio", "/learn"]) if (!pages.includes(page)) throw new Error(`${page} is not among the prerendered pages.`);
for (const type of [".js", ".css", ".woff2"]) if (!assets.some((path) => path.endsWith(type))) throw new Error(`No ${type} file in .next/static.`);

await build({
  entryPoints: [at("service-worker/main.ts")],
  outfile: at("public/sw.js"),
  bundle: true,
  minify: true,
  target: ["chrome109", "firefox115", "safari15.4"],
  define: { __BUILD__: JSON.stringify({ version, assets, pages }) },
  logLevel: "warning",
});
console.log(`Service worker: ${assets.length} files and ${pages.length} pages work without a connection.`);

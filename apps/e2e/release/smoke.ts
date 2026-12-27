import { checkRelease, report } from "./checks.js";

const [web, api, commit, ...rest] = process.argv.slice(2);
const isOrigin = (value: string | undefined): value is string => value !== undefined && URL.canParse(value) && new URL(value).origin === value;
if (!isOrigin(web) || !isOrigin(api) || rest.length > 0) {
  console.error("Usage: pnpm smoke https://web.example.com https://api.example.com [full ID of the commit that should run]");
  process.exit(2);
}
if (!report(await checkRelease({ web, api, commit }))) process.exitCode = 1;

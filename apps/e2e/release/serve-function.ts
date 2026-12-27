// Started by `rehearse.ts` with Node.js alone, so that the function gets nothing but what it brought along.
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer, type RequestListener } from "node:http";
import { pathToFileURL } from "node:url";

const [entry, port] = process.argv.slice(2);
if (entry === undefined || port === undefined) throw new Error("Usage: node serve-function.ts <entry> <port>");

// How Vercel lets a function say that it still works on something. See `apps/api/src/vercel.ts`.
const requests = new AsyncLocalStorage<{ waitUntil: () => void }>();
(globalThis as { [key: symbol]: unknown })[Symbol.for("@vercel/request-context")] = { get: () => requests.getStore() };

const { default: app } = await import(pathToFileURL(entry).href) as { default: RequestListener };
createServer((request, response) => {
  let staysAwake = false;
  requests.run({ waitUntil: () => { staysAwake = true; } }, () => app(request, response));
  if (!staysAwake) throw new Error(`Nothing keeps the function awake while it answers ${request.url}`);
}).listen(Number(port), "127.0.0.1");

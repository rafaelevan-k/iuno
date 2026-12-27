import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

/** A server that takes what Sentry would get, so a test can read what really left the process. */
export async function startFakeSentry() {
  const received: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      received.push(`${request.url}\n${JSON.stringify(request.headers)}\n${(request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString()}`);
      response.setHeader("Access-Control-Allow-Origin", "*").end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  /** Each line that is JSON: headers, errors, and lists of spans or metrics. */
  const parts = () => received.flatMap((message) => message.split("\n").slice(2).filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>));
  const listed = (type: string) => received.flatMap((message) => {
    const lines = message.split("\n").slice(2).filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
    return lines.flatMap((line, index) => line.type === type ? [lines[index + 1]!] : []);
  });
  return {
    dsn: `http://0123456789abcdef0123456789abcdef@127.0.0.1:${port}/1`,
    /** Everything, exactly as it came. */
    received,
    parts,
    errors: () => listed("event"),
    spans: () => listed("span").flatMap(({ items }) => items as Record<string, unknown>[]),
    metrics: () => listed("trace_metric").flatMap(({ items }) => items as Record<string, unknown>[]),
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

export type FakeSentry = Awaited<ReturnType<typeof startFakeSentry>>;

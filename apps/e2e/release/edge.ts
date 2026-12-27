import { request as ask } from "node:http";
import { createServer } from "node:https";

export type Certificate = { cert: string; key: string };

/**
 * Stands in front of an app like the network of Vercel: it speaks HTTPS, and says itself who is
 * visiting. Everybody who comes through the same edge has the same address, `visitor`.
 */
export async function startEdge({ port, target, visitor, certificate }: { port: number; target: number; visitor: string; certificate: Certificate }) {
  const server = createServer(certificate, (request, response) => {
    const headers = { ...request.headers, "x-forwarded-for": visitor, "x-real-ip": visitor, "x-forwarded-proto": "https", "x-forwarded-host": request.headers.host };
    const passed = ask({ host: "127.0.0.1", port: target, method: request.method, path: request.url, headers }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
      answer.pipe(response);
      // An answer may take long to begin its second part, and its first part is of use until then.
      response.flushHeaders();
      answer.on("error", () => response.destroy());
    });
    passed.on("error", () => { if (response.headersSent) response.destroy(); else response.writeHead(502).end(); });
    response.on("close", () => passed.destroy());
    request.pipe(passed);
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject).listen(port, "127.0.0.1", resolve); });
  return { close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}

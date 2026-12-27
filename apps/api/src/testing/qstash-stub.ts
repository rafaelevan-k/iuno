import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Signs like QStash does: an HS256 token that covers the address and the text. */
export function signLikeQStash(body: string, { url, key, ageSeconds = 0 }: { url: string; key: string; ageSeconds?: number }): string {
  const now = Math.floor(Date.now() / 1_000) - ageSeconds;
  const content = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: "Upstash", sub: url, iat: now, nbf: now, exp: now + 300, jti: "jwt_test",
    body: createHash("sha256").update(body).digest("base64url"),
  })}`;
  return `${content}.${createHmac("sha256", key).update(content).digest("base64url")}`;
}

/** Takes messages like QStash does, and delivers each one once, after its delay. */
export async function createQStashStub({ signingKey }: { signingKey: string }) {
  const token = "test-token";
  const timers = new Set<NodeJS.Timeout>();
  const answers: number[] = [];
  let released: Promise<void> = Promise.resolve();

  /** What a schedule does as well. */
  const deliver = async (url: string, body = "") => {
    await released;
    const { status } = await fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json", "Upstash-Signature": signLikeQStash(body, { url, key: signingKey }) } });
    answers.push(status);
    return status;
  };

  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const url = request.url?.split("/v2/publish/")[1];
    if (request.method !== "POST" || url === undefined || request.headers.authorization !== `Bearer ${token}`) return response.writeHead(401).end("{}");
    const timer = setTimeout(() => {
      timers.delete(timer);
      void deliver(url, Buffer.concat(chunks).toString()).catch(() => answers.push(0));
    }, 1_000 * Number.parseInt(String(request.headers["upstash-delay"] ?? "0"), 10));
    timers.add(timer);
    return response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ messageId: "msg_test" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    deliver,
    /** What the receiver answered to each message; 0 when it could not be reached. */
    answers: answers as readonly number[],
    /** Keeps every message back until the returned function is called. */
    hold: () => {
      let release = () => {};
      released = new Promise((resolve) => { release = resolve; });
      return release;
    },
    close: () => new Promise<void>((resolve) => {
      for (const timer of timers) clearTimeout(timer);
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

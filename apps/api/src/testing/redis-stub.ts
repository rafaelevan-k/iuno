import { createHash } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Socket } from "node:net";

/**
 * Speaks just enough of the Redis protocol to count requests. CI runs the same
 * tests against a real Redis; this keeps them running on every computer.
 */
export async function createRedisStub() {
  const scripts = new Set<string>();
  const counts = new Map<string, { hits: number; until: number }>();
  const sockets = new Set<Socket>();
  const bulk = (value: string) => `$${Buffer.byteLength(value)}\r\n${value}\r\n`;

  const answer = ([name = "", ...rest]: string[]): string => {
    switch (name.toUpperCase()) {
      case "HELLO": return "%1\r\n+proto\r\n:3\r\n";
      case "SCRIPT": {
        const sha = createHash("sha1").update(rest[1] ?? "").digest("hex");
        scripts.add(sha);
        return bulk(sha);
      }
      case "EVALSHA": {
        const [sha = "", , key = "", windowMs = "0"] = rest;
        if (!scripts.has(sha)) return "-NOSCRIPT No matching script.\r\n";
        const now = Date.now();
        const current = counts.get(key);
        const next = current && current.until > now
          ? { ...current, hits: current.hits + 1 }
          : { hits: 1, until: now + Number(windowMs) };
        counts.set(key, next);
        return `*2\r\n:${next.hits}\r\n:${next.until - now}\r\n`;
      }
      default: return "+OK\r\n";
    }
  };

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);
    let buffer = "";
    socket.on("data", (data) => {
      buffer += data.toString("latin1");
      // A command is "*<count>" followed by "$<length>" and a value, repeated.
      for (;;) {
        const count = Number(/^\*(\d+)\r\n/.exec(buffer)?.[1] ?? NaN);
        if (Number.isNaN(count)) return;
        let offset = buffer.indexOf("\r\n") + 2;
        const command: string[] = [];
        while (command.length < count) {
          const end = buffer.indexOf("\r\n", offset);
          const length = Number(buffer.slice(offset + 1, end));
          if (end < 0 || buffer.length < end + length + 4) return;
          command.push(buffer.slice(end + 2, end + 2 + length));
          offset = end + length + 4;
        }
        buffer = buffer.slice(offset);
        socket.write(answer(command));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };

  return {
    url: `redis://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}

/** The REST API of Upstash, which takes a command as a JSON array. */
export async function createUpstashStub() {
  const token = "test-token";
  const scripts = new Set<string>();
  const counts = new Map<string, number>();
  const server = createHttpServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const [name = "", ...rest] = JSON.parse(Buffer.concat(chunks).toString()) as string[];
    const reply = (status: number, body: object) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (request.headers.authorization !== `Bearer ${token}`) return reply(401, { error: "Unauthorized" });
    if (name === "SCRIPT") {
      const sha = createHash("sha1").update(rest[1] ?? "").digest("hex");
      scripts.add(sha);
      return reply(200, { result: sha });
    }
    const [sha = "", , key = "", windowMs = "0"] = rest;
    if (name !== "EVALSHA" || !scripts.has(sha)) return reply(400, { error: "NOSCRIPT No matching script." });
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return reply(200, { result: [counts.get(key), Number(windowMs)] });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";

import { expect, it } from "vitest";

import { createDatabaseClient, pingDatabase } from "./client.js";

it("closes within seconds while the database does not answer", async () => {
  const silent = createServer((socket) => socket.on("error", () => undefined)).listen(0, "127.0.0.1");
  await once(silent, "listening");
  const { port } = silent.address() as AddressInfo;
  const client = createDatabaseClient({ connectionString: `postgresql://postgres:test@127.0.0.1:${port}/postgres` });

  const connected = once(silent, "connection");
  const query = expect(pingDatabase(client.db)).rejects.toThrow();
  await connected;
  await client.close();
  await query;
  silent.close();
}, 9_000);

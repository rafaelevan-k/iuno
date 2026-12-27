import { connect, createServer, type Socket } from "node:net";

export type SlowConnection = {
  /** The same address, reached through this connection. */
  addressFor: (address: string) => string;
  /** Changes how long an answer takes from now on; `null` stops answering at all, without closing anything. */
  setRoundTrip: (milliseconds: number | null) => void;
  /** How many answers were waited for since the last time this was asked. */
  countRoundTrips: () => number;
  close: () => Promise<void>;
};

/**
 * Stands between the API and the database as the network does: a question and
 * its answer together take this long, however quick the database itself is.
 */
export async function createSlowConnection(target: { host: string; port: number }, roundTripMs: number): Promise<SlowConnection> {
  let delay: number | null = roundTripMs;
  let roundTrips = 0;
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    const database = connect(target.port, target.host);
    let asking = false;
    const forward = (from: Socket, to: Socket, isQuestion: boolean) => {
      from.setNoDelay(true);
      sockets.add(from);
      let last: Promise<unknown> = Promise.resolve();
      from.on("data", (data) => {
        // Whatever is sent before the answer comes travels together.
        if (isQuestion && !asking) roundTrips += 1;
        asking = isQuestion;
        if (delay === null) return;
        const arrived = new Promise((resolve) => setTimeout(resolve, delay! / 2));
        last = Promise.all([last, arrived]).then(() => to.writable && to.write(data));
      });
      from.on("error", () => to.destroy());
      from.on("close", () => {
        sockets.delete(from);
        void last.then(() => to.destroy());
      });
    };
    forward(client, database, true);
    forward(database, client, false);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The connection has no port");
  return {
    addressFor: (original) => {
      const url = new URL(original);
      url.hostname = "127.0.0.1";
      url.port = String(address.port);
      return url.href;
    },
    setRoundTrip: (milliseconds) => { delay = milliseconds; },
    countRoundTrips: () => {
      const counted = roundTrips;
      roundTrips = 0;
      return counted;
    },
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      for (const socket of sockets) socket.destroy();
    }),
  };
}

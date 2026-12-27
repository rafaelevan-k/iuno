import { readApiConfig } from "@iuno/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";
import { listRoutePatterns } from "../routes.js";
import { fillAccount, OWNER, SMALL, useMore, type Account } from "./account.js";
import { createClient, type Call, type Timing } from "./client.js";
import { measure, percentile } from "./measure.js";
import { NOT_MEASURED } from "./scenarios.js";
import { startStack, type Stack } from "../stack/stack.js";

/**
 * Small enough for every run of the tests. How fast an answer is depends on the
 * machine, so this looks at what does not: how often the API asks the database.
 * `pnpm perf:api` measures times, with the data of five years.
 */
describe("the work behind every route", () => {
  const timings: Timing[] = [];
  let stack: Stack;
  let call: Call;
  let account: Account;

  beforeAll(async () => {
    stack = await startStack({ ownerEmail: OWNER.email });
    ({ call } = createClient(stack.address, { countRoundTrips: stack.connections.requests.countRoundTrips, onAnswer: (timing) => timings.push(timing) }));
    account = await fillAccount(call, stack, SMALL);
  }, 120_000);
  afterAll(() => stack?.close());

  const visitAll = async () => {
    timings.length = 0;
    const measured = await measure({ call, timings, stack, account, rounds: 1, warmUp: 0 });
    // A larger file comes in more parts.
    return new Map(measured.filter(({ route }) => !route.includes("/download")).map((row) => [row.route, row.roundTrips]));
  };

  it("is the same when there is more data", async () => {
    const before = await visitAll();
    account = await useMore(call, stack, account, { ...SMALL, watched: 9, journalEntries: 9, recommendations: 2, conversations: 3, records: 30 });
    const after = await visitAll();
    expect([...after].filter(([route, roundTrips]) => roundTrips > before.get(route)!).map(([route, roundTrips]) => `${route}: ${before.get(route)}, then ${roundTrips}`)).toEqual([]);
  }, 180_000);

  it("is known for every route", () => {
    const routes = listRoutePatterns(createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: async () => undefined }));
    const visited = new Set<string>(timings.map(({ route }) => route));
    expect(routes.filter((route) => !visited.has(route) && !(route in NOT_MEASURED))).toEqual([]);
    expect(Object.keys(NOT_MEASURED).filter((route) => !routes.includes(route) || visited.has(route))).toEqual([]);
  });
});

it("takes the time that 95 of 100 answers needed at most", () => {
  const times = Array.from({ length: 100 }, (_, index) => 100 - index);
  expect([percentile(times, 0.5), percentile(times, 0.95), percentile([7], 0.95), percentile([], 0.95)]).toEqual([50, 95, 7, 0]);
});

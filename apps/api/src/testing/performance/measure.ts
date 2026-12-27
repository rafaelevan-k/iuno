import { waitForJobs, type Account } from "./account.js";
import type { Call, Timing } from "./client.js";
import { scenarios } from "./scenarios.js";
import type { Stack } from "../stack/stack.js";

export type Measured = { route: string; count: number; median: number; p95: number; slowest: number; roundTrips: number };

/** The time within which this share of the answers came. */
export function percentile(times: readonly number[], share: number): number {
  const sorted = [...times].sort((one, other) => one - other);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0;
}

export function summarize(timings: readonly Timing[]): Measured[] {
  const byRoute = new Map<string, Timing[]>();
  for (const timing of timings) {
    const name = timing.note === undefined ? timing.route : `${timing.route} (${timing.note})`;
    byRoute.set(name, [...byRoute.get(name) ?? [], timing]);
  }
  return [...byRoute].map(([route, found]) => {
    const times = found.map(({ milliseconds }) => milliseconds);
    return { route, count: times.length, median: percentile(times, 0.5), p95: percentile(times, 0.95), slowest: Math.max(...times), roundTrips: Math.max(...found.map(({ roundTrips }) => roundTrips)) };
  });
}

/** Goes through every scenario this many times, after as many times that do not count. */
export async function measure({ call, timings, stack, account, rounds, warmUp = 1, only, onRound = () => undefined }: {
  call: Call; timings: Timing[]; stack: Stack; account: Account; rounds: number; warmUp?: number; only?: string | undefined; onRound?: (round: number, name: string) => void;
}): Promise<Measured[]> {
  for (const [name, visit] of Object.entries(scenarios)) {
    if (only !== undefined && !name.includes(only)) continue;
    for (let round = 0; round < warmUp + rounds; round += 1) {
      const before = timings.length;
      try {
        await visit({ call, db: stack.owner.db, account }, round);
      } catch (error) {
        throw new Error(`In "${name}", round ${round}`, { cause: error });
      }
      await waitForJobs(stack.owner.db);
      if (round < warmUp) timings.length = before;
      onRound(round, name);
    }
  }
  return summarize(timings);
}

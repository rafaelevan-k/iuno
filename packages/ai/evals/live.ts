import { costOf, largestCostOf } from "../src/cost.js";
import type { PricedModel } from "../src/models.js";
import type { AiProvider } from "../src/provider.js";
import { parseDecimal } from "@iuno/domain/decimal";

import { runCase, wasAnswered } from "./evaluate.js";
import type { BaseCase, BaseData, Suite, Transcript } from "./suite.js";

/** The next request could cost more than what is left. */
export class LimitReached extends Error {}

/** Few enough for the smallest accounts at a provider. */
const AT_ONCE = 3;

/**
 * Asks a real model, and stops before a request that could go over the limit.
 * The most that a request can cost is set aside before it leaves, so several at
 * once cannot spend the same money. Returns whatever was answered until then.
 */
export async function askAll<Case extends BaseCase, Data extends BaseData, Output>(suite: Suite<Case, Data, Output>, cases: readonly Case[], { provider, model, idrPerUsd, limit, onAnswer }: Readonly<{
  provider: AiProvider;
  model: PricedModel;
  idrPerUsd: string;
  /** In rupiah, for everything together. */
  limit: string;
  onAnswer?: (transcript: Transcript<Case, Data["context"], Output>, spent: bigint) => void;
}>): Promise<Readonly<{ transcripts: readonly Transcript<Case, Data["context"], Output>[]; spentMinor: bigint; stoppedBy: "limit" | "provider" | null }>> {
  const limitMinor = parseDecimal(limit, 2);
  const minorOf = ({ idr }: Readonly<{ idr: string }>) => parseDecimal(idr, 2);
  const transcripts: Transcript<Case, Data["context"], Output>[] = [];
  const waiting = [...cases];
  let [spentMinor, reservedMinor] = [0n, 0n];
  let stoppedBy: "limit" | "provider" | null = null;
  const wakeUp: (() => void)[] = [];
  const nextAnswer = () => new Promise<void>((resolve) => { wakeUp.push(resolve); });

  async function work() {
    for (let next = waiting.shift(); next !== undefined && stoppedBy === null; next = waiting.shift()) {
      let reserve = 0n;
      try {
        const transcript = await runCase(suite, next, {
          provider, model,
          async beforeRequest(inputTokens) {
            const largest = minorOf(largestCostOf(model, inputTokens, idrPerUsd));
            // Most answers cost far less than what was set aside for them, so there may be room in a moment.
            while (spentMinor + reservedMinor + largest > limitMinor) {
              if (reservedMinor === 0n) throw new LimitReached();
              await nextAnswer();
            }
            reserve = largest;
            reservedMinor += reserve;
          },
          afterRequest(usage) {
            reservedMinor -= reserve;
            // Nobody said what it cost, so it counts as the most that it can have cost.
            spentMinor += usage === null ? reserve : minorOf(costOf(model, usage, idrPerUsd));
            reserve = 0n;
            for (const resolve of wakeUp.splice(0)) resolve();
          },
        });
        transcripts.push(transcript);
        onAnswer?.(transcript, spentMinor);
        // Out of reach for one is out of reach for all, and trying on costs time and money.
        if (!wasAnswered(transcript)) stoppedBy ??= "provider";
      } catch (error) {
        if (!(error instanceof LimitReached)) throw error;
        stoppedBy ??= "limit";
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { transcripts, spentMinor, stoppedBy };
}

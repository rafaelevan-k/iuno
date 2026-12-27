import type { BacktestReport } from "@iuno/backtest";
import { RecommendationPolicyRepository, type IunoDatabase } from "@iuno/db";

import { addPolicy } from "../recommendations/policy.js";

/**
 * Keeps the weights that a backtest proposes as a version that nobody uses. Only
 * the owner can activate it, with `pnpm policy activate`.
 */
export async function storeProposal(db: IunoDatabase, { proposal }: Pick<BacktestReport, "proposal">): Promise<"nothing" | "known" | "stored"> {
  if (proposal === null) return "nothing";
  // The name says which weights it has, so a second time it is the same one.
  if (await new RecommendationPolicyRepository(db).find(proposal.version) !== undefined) return "known";
  await addPolicy(db, proposal);
  return "stored";
}

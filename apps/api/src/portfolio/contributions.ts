import type { PortfolioContributions } from "@iuno/contracts";
import type { PortfolioRepository } from "@iuno/db";
import { summarizeContributions } from "@iuno/domain/portfolio";

import { jakartaDateOf } from "../jakarta-time.js";
import { moneyFromMinor, moneyToMinor } from "./amounts.js";

const SHOWN_MONTHS = 12;

export interface ContributionOperations {
  getContributions(): Promise<PortfolioContributions>;
}

/** What was put in per month, from the deposits in the ledger as it is now. */
export class ContributionService implements ContributionOperations {
  constructor(
    private readonly ledger: Pick<PortfolioRepository, "listDeposits">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getContributions(): Promise<PortfolioContributions> {
    const now = this.now();
    const deposits = await this.ledger.listDeposits(now);
    const { months, firstMonth, streak } = summarizeContributions({
      deposits: deposits.map(({ occurredAt, cashAmount }) => ({ date: jakartaDateOf(occurredAt), amountMinor: moneyToMinor(cashAmount) })),
      today: jakartaDateOf(now),
      shownMonths: SHOWN_MONTHS,
    });
    return {
      currency: "IDR",
      months: months.map(({ month, depositsMinor }) => ({ month, deposits: moneyFromMinor(depositsMinor) })),
      firstMonth,
      streak,
    };
  }
}

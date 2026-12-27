import { describe, expect, it } from "vitest";

import { SMALL } from "../performance/account.js";
import { rehearse } from "./rehearse.js";

describe("losing the database", () => {
  it("costs nothing that was in the backup: the same totals, the same decisions, and the same login", async () => {
    const { backup, before, after } = await rehearse(SMALL);
    expect(backup.contents.transactions!.rows).toBe(SMALL.transactions);
    const [user, ...others] = Object.values(before.users);
    expect(others).toEqual([]);
    expect(user).toMatchObject({ recommendations: { count: SMALL.recommendations, different: [] }, journal: { count: SMALL.journalEntries, unreadable: 0 } });
    expect(Number(user!.portfolio.totalValue)).toBeGreaterThan(0);
    expect(after.users).toEqual(before.users);
    expect(after.answers).toEqual(before.answers);
  }, 180_000);
});

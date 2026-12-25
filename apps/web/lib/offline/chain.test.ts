import { SyncOperationSchema, type CreatePortfolioTransaction } from "@iuno/contracts";
import { describe, expect, it } from "vitest";
import { deposit, subscription } from "@/test/fixtures";
import { makeEntry } from "@/test/journal-handlers";
import { directOperationOf, pendingOf, planChange, planDiscard, type Change, type Queued } from "./chain";

const NEW_ID = "00000000-0000-4000-8000-0000000000a1";
const data = (grossAmount: string): CreatePortfolioTransaction => ({ type: "cash_deposit", currency: "IDR", grossAmount, feeAmount: "0", taxAmount: "0", occurredAt: "2026-12-24T03:00:00.000Z" });
const change = (overrides: Partial<Change> = {}): Change => ({ id: crypto.randomUUID(), entity: "transaction", entityId: NEW_ID, seen: null, data: data("100"), ...overrides }) as Change;
const correction = (amount: string | null) => change({ entityId: deposit.id, seen: deposit, data: amount === null ? null : data(amount) } as Partial<Change>);

/** The queue as it is after these changes. `sent`: the server may have what was there before the change. */
function after(changes: readonly (Change | "sent" | "failed" | "conflict")[]) {
  let chain: Queued[] = [];
  let next = 1;
  for (const item of changes) {
    if (typeof item === "string") {
      chain = chain.map((queued, index) => index < chain.length - 1 ? queued : { ...queued, ...(item === "sent" ? { isSent: true } : item === "failed" ? { status: "failed", isSent: false } : { status: "conflict", isSent: true }) });
      continue;
    }
    const { remove, add } = planChange(chain, item);
    chain = chain.filter(({ order }) => !remove.includes(order));
    if (add === null) continue;
    SyncOperationSchema.parse(add.operation);
    const { id, entity, entityId } = add.operation;
    chain.push({ order: add.order ?? next++, id, entity, entityId, operation: add.operation, seen: add.seen, status: "waiting", isSent: false, attempts: 0, retryAt: 0, createdAt: 0, problem: null });
  }
  return chain;
}
const operations = (chain: readonly Queued[]) => chain.map(({ operation }) => operation);

describe("a change that waits", () => {
  it("names what the user saw", () => {
    const wish = change({ entityId: subscription.id, seen: subscription, data: data("5") } as Partial<Change>);
    expect(operations(after([wish]))).toEqual([{
      id: wish.id, entity: "transaction", entityId: subscription.id, operation: "update", data: data("5"),
      base: { version: subscription.version, data: { type: "subscription", currency: "IDR", instrumentId: subscription.instrument!.id, quantity: "131.2804", unitPrice: "1523.4567", grossAmount: "200000", feeAmount: "0", taxAmount: "0", occurredAt: subscription.occurredAt } },
    }]);
    const entry = makeEntry({ version: 3, thesis: "Lama", expectation: "Naik" });
    expect(directOperationOf({ id: wish.id, entity: "journal_entry", entityId: entry.id, seen: entry, data: null })).toEqual({ id: wish.id, entity: "journal_entry", entityId: entry.id, operation: "delete", base: { version: 3 } });
  });

  it("replaces what the server does not have, at the same place in the queue", () => {
    const [first, second] = [change(), change({ data: data("200") })];
    const chain = after([first, second]);
    expect(operations(chain)).toEqual([{ id: second.id, entity: "transaction", entityId: NEW_ID, operation: "create", data: data("200") }]);
    expect(chain[0]!.order).toBe(1);
  });

  it("keeps saying what was on screen before the first change", () => {
    const [chain] = after([correction("200"), correction("300")]);
    expect(chain!.operation).toMatchObject({ operation: "update", data: { grossAmount: "300" }, base: { version: deposit.version, data: { grossAmount: "500000" } } });
    const [deletion] = after([correction("200"), correction(null)]);
    expect(deletion!.operation).toEqual({ id: deletion!.id, entity: "transaction", entityId: deposit.id, operation: "delete", base: { version: deposit.version } });
    const [restored] = after([correction(null), correction("200")]);
    expect(restored!.operation).toMatchObject({ operation: "update", base: { version: deposit.version, data: { grossAmount: "500000" } } });
  });

  it("leaves nothing when something is deleted that never got there", () => {
    expect(after([change(), change({ data: null })])).toEqual([]);
    expect(after([change(), "failed", change({ data: null })])).toEqual([]);
  });

  it("builds on what the server may have", () => {
    const first = change();
    const [created, updated] = after([first, "sent", change({ data: data("200") })]);
    expect(created!.operation).toEqual({ id: first.id, entity: "transaction", entityId: NEW_ID, operation: "create", data: data("100") });
    expect(updated!.operation).toMatchObject({ operation: "update", data: data("200"), base: { operationId: first.id, data: data("100") } });
    const [, deletion] = after([first, "sent", change({ data: null })]);
    expect(deletion!.operation).toMatchObject({ operation: "delete", base: { operationId: first.id } });
  });

  it("starts again from the first one that was refused, whatever was built on it", () => {
    const chain = after([change(), "sent", change({ data: data("200") })]);
    chain[0] = { ...chain[0]!, isSent: false, status: "failed" };
    const { remove, add } = planChange(chain, change({ data: data("300") }));
    expect(remove).toEqual([1, 2]);
    expect(add).toMatchObject({ order: 1, operation: { operation: "create", data: data("300") } });
    expect(planDiscard(chain)).toEqual({ remove: [1, 2], add: null });
  });

  it("is never thrown away while the server may have it", () => {
    expect(planDiscard(after([change(), "sent"])).remove).toEqual([]);
    expect(planDiscard(after([correction("200"), "conflict"])).remove).toEqual([]);
  });
});

describe("what the user sees of it", () => {
  const seen = (chain: readonly Queued[]) => pendingOf(chain)[0]!;

  it("is one thing per entry, as it is going to be", () => {
    expect(seen(after([change(), "sent", change({ data: data("200") })]))).toMatchObject({ kind: "create", status: "waiting", data: { grossAmount: "200" }, seen: null, canDiscard: false });
    expect(seen(after([correction("200")]))).toMatchObject({ kind: "update", data: { grossAmount: "200" }, seen: { id: deposit.id }, canDiscard: true });
    expect(seen(after([correction(null)]))).toMatchObject({ kind: "delete", data: null, seen: { id: deposit.id } });
    // Nothing on the server tells what this was about.
    expect(seen(after([change(), "sent", change({ data: null })]))).toMatchObject({ kind: "delete", data: { grossAmount: "100" }, seen: null });
    expect(pendingOf([...after([change()]), ...after([correction("200")])]).map(({ entityId }) => entityId)).toEqual([NEW_ID, deposit.id]);
  });

  it("has the state that needs the user most", () => {
    const chain = after([correction("200"), "conflict", correction("300")]);
    expect(seen(chain)).toMatchObject({ status: "conflict", canDiscard: false, data: { grossAmount: "300" } });
    expect(seen(after([correction("200"), "failed"]))).toMatchObject({ status: "failed", canDiscard: true });
  });
});

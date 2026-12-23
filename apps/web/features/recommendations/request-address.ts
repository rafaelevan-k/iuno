import { InvestableAssetClassSchema, MoneyAmountSchema, type InvestableAssetClass } from "@iuno/contracts";
import { z } from "zod";

/** What a link to the form can fill in. */
export type RequestStart = {
  goalId?: string | undefined;
  /** Only judge these. */
  instrumentIds?: readonly string[] | undefined;
  assetClasses?: readonly InvestableAssetClass[] | undefined;
  amount?: string | undefined;
};

export const REQUEST_PAGE = "/recommendations/new";
/** Every recommendation so far. */
export const HISTORY_PAGE = "/recommendations";
export const recommendationPage = (id: string) => `${HISTORY_PAGE}/${id}`;
export const requestStatusPage = (jobId: string) => `/recommendations/requests/${jobId}`;

/** The form with these filled in. */
export function requestAddress({ goalId, instrumentIds = [], assetClasses = [], amount }: RequestStart): string {
  const query = new URLSearchParams([
    ...(goalId === undefined ? [] : [["goal", goalId]]),
    ...instrumentIds.map((id) => ["instrument", id]),
    ...assetClasses.map((assetClass) => ["class", assetClass]),
    ...(amount === undefined ? [] : [["amount", amount]]),
  ]).toString();
  return query === "" ? REQUEST_PAGE : `${REQUEST_PAGE}?${query}`;
}

const uuid = z.uuid();
const valid = <Value>(schema: z.ZodType<Value>, values: readonly (string | null)[]) => [...new Set(values.flatMap((value) => {
  const read = schema.safeParse(value);
  return read.success ? [read.data] : [];
}))];

/** Leaves out whatever it cannot read: the user sees what is filled in. */
export function readRequestStart(address: { get(name: string): string | null; getAll(name: string): string[] }): RequestStart {
  const [goalId] = valid(uuid, [address.get("goal")]);
  const [amount] = valid(MoneyAmountSchema, [address.get("amount")]);
  return {
    goalId: goalId?.toLowerCase(),
    amount,
    instrumentIds: valid(uuid, address.getAll("instrument").map((id) => id.toLowerCase())),
    assetClasses: valid(InvestableAssetClassSchema, address.getAll("class")),
  };
}

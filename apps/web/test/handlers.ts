import {
  CreatePortfolioTransactionSchema,
  InstrumentPageSchema,
  PortfolioTransactionDetailSchema,
  PortfolioTransactionPageSchema,
  PortfolioTransactionQuerySchema,
  PortfolioTransactionSchema,
  PROBLEM_CODES,
  ReadinessResponseSchema,
  type CreatePortfolioTransaction,
  type PortfolioContributions,
  type PortfolioInstrument,
  type PortfolioPerformance,
  type PortfolioSummary,
  type PortfolioTransaction,
  type ValidationIssue,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { corporateActionHandlers } from "./corporate-action-handlers";
import { catalogInstrument, contributions, deposit, emptyContributions, emptyPerformance, emptySummary, fixture, moneyMarketFund, performance, subscription, summary } from "./fixtures";
import { COMPLETE_PROFILE, onboardingHandlers } from "./onboarding-handlers";
import { invalid, problem, readMutation, rejectMissingKey } from "./problems";
import { watchlistHandlers } from "./watchlist-handlers";

type Ledger = { summary: PortfolioSummary; performance?: PortfolioPerformance; contributions?: PortfolioContributions; transactions: PortfolioTransaction[]; instruments: PortfolioInstrument[] };

const TRANSACTIONS = "*/v1/portfolio/transactions";
const TRANSACTION = `${TRANSACTIONS}/:id`;

/**
 * A working API with its own ledger. It stores what the page sends but does not
 * calculate the summary or the cash effect: the API does that and tests it.
 */
export function ledgerHandlers(initial: Ledger): HttpHandler[] {
  const ledger = { ...initial, transactions: [...initial.transactions] };
  const find = (id: unknown) => ledger.transactions.findIndex((item) => item.id === id);

  function store(input: CreatePortfolioTransaction, id: string, version: number): PortfolioTransaction {
    return fixture(PortfolioTransactionSchema, {
      ...deposit,
      id,
      version,
      type: input.type,
      instrument: ledger.instruments.find((item) => item.id === input.instrumentId) ?? null,
      quantity: input.quantity ?? null,
      unitPrice: input.unitPrice ?? null,
      grossAmount: input.grossAmount,
      feeAmount: input.feeAmount,
      taxAmount: input.taxAmount,
      cashAmount: input.grossAmount,
      occurredAt: input.occurredAt,
      goalId: input.goalId ?? null,
      recommendationId: input.recommendationId ?? null,
      notes: input.notes ?? null,
    });
  }

  /** The entry to change, or the API's answer when it is missing or outdated. */
  function current(request: Request, id: unknown): { index: number; entry: PortfolioTransaction } | Response {
    const index = find(id);
    const entry = ledger.transactions[index];
    if (!entry) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "The requested resource does not exist.");
    const ifMatch = request.headers.get("If-Match");
    if (ifMatch !== null && ifMatch !== `"${entry.version}"`) {
      return problem(request, 412, PROBLEM_CODES.preconditionFailed, "The resource changed since the version in If-Match.");
    }
    return { index, entry };
  }

  return [
    http.get("*/v1/ready", () => HttpResponse.json(fixture(ReadinessResponseSchema, { status: "ready", service: "iuno-api", apiVersion: "v1", timestamp: "2026-12-22T03:00:00.000Z" }))),
    http.get("*/v1/portfolio/summary", () => HttpResponse.json(ledger.summary)),
    http.get("*/v1/portfolio/performance", ({ request }) => HttpResponse.json({ ...(ledger.performance ?? performance), period: new URL(request.url).searchParams.get("period") })),
    http.get("*/v1/portfolio/contributions", () => HttpResponse.json(ledger.contributions ?? contributions)),
    http.get("*/v1/instruments", () => HttpResponse.json(fixture(InstrumentPageSchema, { items: ledger.instruments.map(catalogInstrument), pageInfo: { nextCursor: null, hasNextPage: false } }))),
    http.get(TRANSACTIONS, ({ request }) => {
      const { type, instrumentId, goalId, recommendationId, from, to, status, search, cursor, limit } = PortfolioTransactionQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const day = (item: PortfolioTransaction) => new Date(Date.parse(item.occurredAt) + 7 * 3_600_000).toISOString().slice(0, 10);
      const found = ledger.transactions.filter((item) =>
        (type === undefined || type.includes(item.type))
        && (instrumentId === undefined || item.instrument?.id === instrumentId)
        && (goalId === undefined || item.goalId === goalId)
        && (recommendationId === undefined || item.recommendationId === recommendationId)
        && (from === undefined || day(item) >= from)
        && (to === undefined || day(item) <= to)
        && (status === "all" || (item.voidedAt === null) === (status === "active"))
        && (search === undefined || (item.notes ?? "").toLowerCase().includes(search.toLowerCase())));
      const start = cursor === undefined ? 0 : Number(cursor);
      const hasNextPage = start + limit < found.length;
      return HttpResponse.json(fixture(PortfolioTransactionPageSchema, {
        items: found.slice(start, start + limit),
        pageInfo: { nextCursor: hasNextPage ? String(start + limit) : null, hasNextPage },
      }));
    }),
    http.get(TRANSACTION, ({ request, params }) => {
      const entry = ledger.transactions[find(params.id)];
      if (!entry) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "The requested resource does not exist.");
      return HttpResponse.json(fixture(PortfolioTransactionDetailSchema, {
        ...entry,
        history: [
          { action: "created", actor: "user", occurredAt: entry.createdAt },
          ...(entry.version > 1 ? [{ action: "corrected", actor: "user", occurredAt: entry.updatedAt }] : []),
          ...(entry.voidedAt === null ? [] : [{ action: "voided", actor: "user", occurredAt: entry.voidedAt }]),
        ],
      }));
    }),
    http.post(TRANSACTIONS, async ({ request }) => {
      const input = await readMutation(request, CreatePortfolioTransactionSchema);
      if (input instanceof Response) return input;
      const created = store(input, crypto.randomUUID(), 1);
      ledger.transactions.unshift(created);
      return HttpResponse.json(created, { status: 201, headers: { ETag: `"1"` } });
    }),
    http.put(TRANSACTION, async ({ request, params }) => {
      const input = await readMutation(request, CreatePortfolioTransactionSchema);
      if (input instanceof Response) return input;
      const target = current(request, params.id);
      if (target instanceof Response) return target;
      const version = target.entry.version + 1;
      const replaced = store(input, target.entry.id, version);
      ledger.transactions[target.index] = replaced;
      return HttpResponse.json(replaced, { headers: { ETag: `"${version}"` } });
    }),
    http.delete(TRANSACTION, ({ request, params }) => {
      const target = rejectMissingKey(request) ?? current(request, params.id);
      if (target instanceof Response) return target;
      ledger.transactions[target.index] = { ...target.entry, voidedAt: "2026-12-22T04:00:00.000Z", version: target.entry.version + 1 };
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

const every = (respond: (request: Request) => Response): HttpHandler[] => [http.all("*/v1/*", ({ request }) => respond(request))];
const mutations = (respond: (request: Request) => Response): HttpHandler[] => [
  http.post(TRANSACTIONS, ({ request }) => respond(request)),
  http.put(TRANSACTION, ({ request }) => respond(request)),
  http.delete(TRANSACTION, ({ request }) => respond(request)),
];

/** The default for every test: a finished onboarding and a ledger with one fund and one deposit. */
export const handlers = () => [
  ...corporateActionHandlers().handlers,
  ...watchlistHandlers().handlers,
  ...onboardingHandlers({ consents: ["privacy_notice", "disclaimer"], profile: COMPLETE_PROFILE, step: "confirmation", completed: true }).handlers,
  ...ledgerHandlers({ summary, transactions: [subscription, deposit], instruments: [moneyMarketFund] }),
];

/**
 * Situations a page has to handle. Use as `server.use(...scenarios.offline())`;
 * the next test starts from the default again. `conflict` and `outdated` affect
 * changes only, so the page can still load.
 */
export const scenarios = {
  success: handlers,
  empty: () => ledgerHandlers({ summary: emptySummary, performance: emptyPerformance, contributions: emptyContributions, transactions: [], instruments: [] }),
  unauthenticated: () => every((request) => problem(request, 401, PROBLEM_CODES.authenticationRequired, "Sign in to use this resource.")),
  conflict: () => mutations((request) => problem(request, 409, PROBLEM_CODES.portfolioConflict, "Jumlah penjualan atau pencairan melebihi unit yang tercatat.")),
  outdated: () => mutations((request) => problem(request, 412, PROBLEM_CODES.preconditionFailed, "The resource changed since the version in If-Match.")),
  rateLimited: () => every((request) => problem(request, 429, PROBLEM_CODES.rateLimitExceeded, "Too many requests were sent in the current time window.", { retryAfter: 60 })),
  unavailable: () => every((request) => problem(request, 503, PROBLEM_CODES.serviceUnavailable, "The portfolio service is not configured for this process.")),
  /** The server answers, but something in it went wrong. */
  broken: () => every((request) => problem(request, 500, PROBLEM_CODES.internalServerError, "An unexpected error occurred.")),
  offline: () => every(() => HttpResponse.error()),
  rejected: (errors: ValidationIssue[]) => mutations((request) => invalid(request, errors)),
};

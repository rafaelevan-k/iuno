import {
  CreatePortfolioTransactionSchema,
  IdempotencyKeySchema,
  PortfolioInstrumentListSchema,
  PortfolioTransactionListSchema,
  PortfolioTransactionSchema,
  PROBLEM_CODES,
  ProblemDetailsSchema,
  ReadinessResponseSchema,
  type CreatePortfolioTransaction,
  type PortfolioInstrument,
  type PortfolioSummary,
  type PortfolioTransaction,
  type ProblemCode,
  type ValidationIssue,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { deposit, emptySummary, fixture, moneyMarketFund, subscription, summary } from "./fixtures";

type Ledger = { summary: PortfolioSummary; transactions: PortfolioTransaction[]; instruments: PortfolioInstrument[] };

const TRANSACTIONS = "*/v1/portfolio/transactions";
const TRANSACTION = `${TRANSACTIONS}/:id`;

function problem(request: Request, status: number, code: ProblemCode, detail: string, options: { errors?: ValidationIssue[]; retryAfter?: number } = {}) {
  const body = fixture(ProblemDetailsSchema, {
    type: `urn:iuno:problem:${code.toLowerCase()}`,
    title: code,
    status,
    detail,
    instance: new URL(request.url).pathname,
    code,
    ...(options.errors ? { errors: options.errors } : {}),
  });
  return HttpResponse.json(body, {
    status,
    headers: { "Content-Type": "application/problem+json", ...(options.retryAfter ? { "Retry-After": String(options.retryAfter) } : {}) },
  });
}

const invalid = (request: Request, errors: ValidationIssue[]) =>
  problem(request, 400, PROBLEM_CODES.validationError, "One or more request fields are invalid.", { errors });

function rejectMissingKey(request: Request): Response | null {
  return IdempotencyKeySchema.safeParse(request.headers.get("Idempotency-Key")).success
    ? null
    : invalid(request, [{ path: ["headers", "idempotency-key"], code: "invalid_format", message: "A UUID is required" }]);
}

/** Rejects what the real API rejects: a missing key or a body outside the contract. */
async function readMutation(request: Request): Promise<CreatePortfolioTransaction | Response> {
  const rejected = rejectMissingKey(request);
  if (rejected) return rejected;
  const body = CreatePortfolioTransactionSchema.safeParse(await request.json());
  return body.success ? body.data : invalid(request, body.error.issues.map(({ path, code, message }) => ({ path: ["body", ...path].map((key) => typeof key === "symbol" ? String(key) : key), code, message })));
}

/**
 * A working API with its own ledger. It stores what the page sends but does not
 * calculate the summary or the cash effect: the API does that and tests it.
 */
function ledgerHandlers(initial: Ledger): HttpHandler[] {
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
    http.get("*/v1/instruments", () => HttpResponse.json(fixture(PortfolioInstrumentListSchema, { items: ledger.instruments }))),
    http.get(TRANSACTIONS, () => HttpResponse.json(fixture(PortfolioTransactionListSchema, { items: ledger.transactions }))),
    http.post(TRANSACTIONS, async ({ request }) => {
      const input = await readMutation(request);
      if (input instanceof Response) return input;
      const created = store(input, crypto.randomUUID(), 1);
      ledger.transactions.unshift(created);
      return HttpResponse.json(created, { status: 201, headers: { ETag: `"1"` } });
    }),
    http.put(TRANSACTION, async ({ request, params }) => {
      const input = await readMutation(request);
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
      ledger.transactions.splice(target.index, 1);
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

/** The default for every test: a ledger with one fund and one deposit. */
export const handlers = () => ledgerHandlers({ summary, transactions: [subscription, deposit], instruments: [moneyMarketFund] });

/**
 * Situations a page has to handle. Use as `server.use(...scenarios.offline())`;
 * the next test starts from the default again. `conflict` and `outdated` affect
 * changes only, so the page can still load.
 */
export const scenarios = {
  success: handlers,
  empty: () => ledgerHandlers({ summary: emptySummary, transactions: [], instruments: [] }),
  unauthenticated: () => every((request) => problem(request, 401, PROBLEM_CODES.authenticationRequired, "Sign in to use this resource.")),
  conflict: () => mutations((request) => problem(request, 409, PROBLEM_CODES.portfolioConflict, "Jumlah penjualan atau pencairan melebihi unit yang tercatat.")),
  outdated: () => mutations((request) => problem(request, 412, PROBLEM_CODES.preconditionFailed, "The resource changed since the version in If-Match.")),
  rateLimited: () => every((request) => problem(request, 429, PROBLEM_CODES.rateLimitExceeded, "Too many requests were sent in the current time window.", { retryAfter: 60 })),
  unavailable: () => every((request) => problem(request, 503, PROBLEM_CODES.serviceUnavailable, "The portfolio service is not configured for this process.")),
  offline: () => every(() => HttpResponse.error()),
  rejected: (errors: ValidationIssue[]) => mutations((request) => invalid(request, errors)),
};

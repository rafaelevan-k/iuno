import {
  AiUsageSchema, AskAssistantSchema, AssistantAnswerSchema, AssistantMessageSchema, AssistantOptionsSchema, AssistantReceiptSchema, AssistantSentSchema, AssistantThreadItemSchema, AssistantThreadPageSchema, AssistantThreadSchema,
  MAX_MESSAGES_PER_THREAD, PROBLEM_CODES, ReplaceSettingsSchema,
  type AiObstacle, type AiUsage, type AskAssistant, type AssistantAnswer, type AssistantEvent, type AssistantFailure, type AssistantMessage, type AssistantOptions, type AssistantSent, type AssistantStage, type AssistantThread, type Settings,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { onboardingHandlers } from "./onboarding-handlers";
import { problem, readMutation, rejectMissingKey } from "./problems";
import { makeSettings } from "./recommendation-handlers";

const askedAt = "2026-12-24T03:00:00.000Z";
const happenedAt = "2026-12-24T03:00:05.000Z";
const uuid = (group: number, number: number) => `00000000-0000-4000-8000-${String(group).padStart(6, "0")}${String(number).padStart(6, "0")}`;
/** Not a real one: the page has to show whichever the API names. */
const provider = { id: "contoh-ai", name: "Contoh AI" };

type Answered = Extract<AssistantAnswer, { outcome: "answered" }>;

/** One fact of each sort of evidence, unless a test says otherwise. */
export const makeSent = (overrides: Partial<AssistantSent> = {}): AssistantSent => fixture(AssistantSentSchema, {
  providers: [provider], dataKinds: ["portfolio", "finances"], journal: [], terms: [], earlierMessages: 0,
  facts: [
    { ref: "f1", label: "Dana darurat", value: "Rp6.000.000", about: null, asOf: askedAt, source: null },
    { ref: "f2", label: "Porsi", value: "40%", about: { type: "instrument", id: uuid(9, 1), name: "Reksa Dana Contoh" }, asOf: askedAt, source: "Harga manual" },
  ],
  ...overrides,
});

export const makeAnswer = (overrides: Partial<Answered> = {}): AssistantAnswer => fixture(AssistantAnswerSchema, {
  outcome: "answered", topic: "portfolio",
  summary: { text: "Dana daruratmu cukup untuk tiga bulan.", refs: ["f1"] },
  facts: [{ text: "Dana daruratmu Rp6.000.000.", refs: ["f1"] }],
  inferences: [{ text: "Porsi terbesarmu ada di satu produk.", refs: ["f2"] }],
  assumptions: [], missing: [], watchFor: [], reviewOn: null, followUps: [],
  writtenBy: { provider, model: "contoh-1", prompt: "1", answer: "1", validator: "1" },
  ...overrides,
});

type Happening = AssistantStage | { type: "retrying" | "failed"; reason: AssistantFailure } | { type: "completed" | "cancelled" };
/** The events of a message in order, from the first one on. */
export const messageEvents = (...happenings: Happening[]): AssistantEvent[] => happenings.map((happening, index) =>
  ({ ...(typeof happening === "string" ? { type: "stage" as const, stage: happening } : happening), sequence: index + 1, at: happenedAt }) as AssistantEvent);

/** An answered question, unless the changes say otherwise. */
export const makeMessage = (overrides: Partial<AssistantMessage> = {}): AssistantMessage => fixture(AssistantMessageSchema, {
  id: uuid(2, 1), threadId: uuid(1, 1), question: "Apakah dana daruratku cukup?", dataKinds: ["portfolio", "finances"], instrument: null, askedAt, completedAt: happenedAt,
  status: "completed", failure: null, events: messageEvents("data", "answer", { type: "completed" }), sent: makeSent(), answer: makeAnswer(), ...overrides,
});
/** A question that nobody has started on, or that got as far as these events. */
export const openMessage = (events: AssistantEvent[] = [], overrides: Partial<AssistantMessage> = {}) =>
  makeMessage({ status: events.at(-1)?.type === "stage" ? "running" : "pending", completedAt: null, events, sent: null, answer: null, ...overrides });
export const failedMessage = (reason: AssistantFailure, overrides: Partial<AssistantMessage> = {}) =>
  makeMessage({ status: "failed", failure: reason, answer: null, sent: null, events: messageEvents("data", { type: "failed", reason }), ...overrides });

export const makeThread = (messages: AssistantMessage[] = [makeMessage()], overrides: Partial<AssistantThread> = {}): AssistantThread => fixture(AssistantThreadSchema, {
  id: messages[0]!.threadId, title: messages[0]!.question, messageCount: messages.length, createdAt: askedAt, lastAskedAt: messages.at(-1)!.askedAt, messages, ...overrides,
});

type Kinds = Partial<Record<AssistantOptions["dataKinds"][number]["kind"], AssistantOptions["dataKinds"][number]["obstacle"]>>;
type InitialState = {
  threads?: AssistantThread[];
  /** Replaces what follows from the consents and the settings. */
  obstacle?: AiObstacle;
  budget?: Partial<AiUsage["budget"]>;
  estimate?: AssistantOptions["estimate"];
  /** What stands in the way of a kind, next to the consent for the journal. */
  kinds?: Kinds;
  settings?: Settings;
} & Pick<NonNullable<Parameters<typeof onboardingHandlers>[0]>, "consents" | "consentsFor" | "aiNotice" | "outdated">;

/** Stores questions as the API does, but never answers them: a test does that with `change`. */
export function assistantHandlers({ threads = [], obstacle, budget, estimate = { typical: "150", isMeasured: false, maximum: "900" }, kinds = {}, settings = makeSettings(), consents = ["privacy_notice", "disclaimer", "ai_processing"], ...rest }: InitialState = {}) {
  const onboarding = onboardingHandlers({ consents, ...rest });
  const state = { threads: [...threads], settings, budget: { limit: "75000", used: "15000", uncertain: "0", remaining: "60000", ...budget }, onboarding: onboarding.state, asked: [] as AskAssistant[] };
  const receipts = new Map<string, { threadId: string; messageId: string }>();
  const isAllowed = (type: string) => state.onboarding.consents.some((consent) => consent.type === type && consent.provider === provider.id && consent.granted);
  const isOpen = ({ status }: AssistantMessage) => status === "pending" || status === "running";
  const messages = () => state.threads.flatMap((thread) => thread.messages);

  /** What Iuno did with a question meanwhile. */
  function change(messageId: string, changes: Partial<AssistantMessage>) {
    state.threads = state.threads.map((thread) => ({ ...thread, messages: thread.messages.map((message) => message.id === messageId ? makeMessage({ ...message, ...changes }) : message) }));
  }

  async function ask(request: Request, threadId: string | null) {
    const input = await readMutation(request, AskAssistantSchema);
    if (input instanceof Response) return input;
    const key = request.headers.get("Idempotency-Key")!;
    const known = receipts.get(key);
    if (known) return HttpResponse.json(known, { status: 202 });
    const thread = state.threads.find(({ id }) => id === threadId);
    if (threadId !== null && !thread) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Percakapan ini tidak ditemukan.");
    if (thread?.messages.some(isOpen)) return problem(request, 409, PROBLEM_CODES.jobConflict, "Pertanyaan sebelumnya masih dijawab. Tunggu dulu atau batalkan.");
    if (thread && thread.messages.length >= MAX_MESSAGES_PER_THREAD) return problem(request, 409, PROBLEM_CODES.jobConflict, "Mulai percakapan baru.");
    state.asked.push(input);
    const number = messages().length + 101;
    const message = openMessage([], {
      id: uuid(2, number), threadId: thread?.id ?? uuid(1, number), question: input.question, dataKinds: input.dataKinds, askedAt: new Date().toISOString(),
      instrument: input.instrumentId === null ? null : { id: input.instrumentId, name: "Test Money Market Fund" },
    });
    const changed = makeThread([...thread?.messages ?? [], message], thread && { title: thread.title });
    state.threads = [changed, ...state.threads.filter(({ id }) => id !== changed.id)];
    const receipt = fixture(AssistantReceiptSchema, { threadId: changed.id, messageId: message.id });
    receipts.set(key, receipt);
    return HttpResponse.json(receipt, { status: 202 });
  }

  const handlers: HttpHandler[] = [
    http.get("*/v1/assistant/options", () => HttpResponse.json(fixture(AssistantOptionsSchema, {
      dataKinds: (["portfolio", "goals", "finances", "risk_profile", "journal"] as const).map((kind) => ({
        kind, isOnByDefault: kind !== "journal", obstacle: kind === "journal" && !(isAllowed("ai_processing") && isAllowed("ai_journal_processing")) ? "no_consent" : kinds[kind] ?? null,
      })),
      estimate,
    }))),
    http.get("*/v1/ai/usage", () => HttpResponse.json(fixture(AiUsageSchema, {
      month: "2026-12", obstacle: obstacle ?? (!state.settings.aiEnabled ? "turned_off" : !isAllowed("ai_processing") ? "no_consent" : null),
      model: { provider, id: "contoh-1", name: "Contoh 1" }, budget: state.budget, estimate: null, idrPerUsd: "21000", byModel: [],
    }))),
    http.get("*/v1/settings", () => HttpResponse.json(state.settings)),
    http.put("*/v1/settings", async ({ request }) => {
      const input = await readMutation(request, ReplaceSettingsSchema);
      if (input instanceof Response) return input;
      if (request.headers.get("If-Match") !== `"${state.settings.version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
      state.settings = makeSettings({ ...input, version: state.settings.version + 1, updatedAt: happenedAt });
      return HttpResponse.json(state.settings);
    }),
    http.get("*/v1/assistant/threads", ({ request }) => {
      const query = new URL(request.url).searchParams;
      const [start, limit] = [Number(query.get("cursor") ?? 0), Number(query.get("limit") ?? 20)];
      const hasNextPage = state.threads.length > start + limit;
      return HttpResponse.json(fixture(AssistantThreadPageSchema, {
        items: state.threads.slice(start, start + limit).map((thread) => AssistantThreadItemSchema.strip().parse(thread)),
        pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null },
      }));
    }),
    http.get("*/v1/assistant/threads/:id", ({ request, params }) => {
      const thread = state.threads.find(({ id }) => id === params.id);
      return thread ? HttpResponse.json(thread) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Percakapan ini tidak ditemukan.");
    }),
    http.post("*/v1/assistant/threads", ({ request }) => ask(request, null)),
    http.post("*/v1/assistant/threads/:id/messages", ({ request, params }) => ask(request, String(params.id))),
    http.post("*/v1/assistant/messages/:id/cancel", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      const message = messages().find(({ id }) => id === params.id);
      if (!message) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Pertanyaan ini tidak ditemukan.");
      if (isOpen(message)) change(message.id, { status: "cancelled", completedAt: happenedAt, events: [...message.events, { type: "cancelled", sequence: message.events.length + 1, at: happenedAt }] });
      return HttpResponse.json({ threadId: message.threadId, messageId: message.id });
    }),
    http.delete("*/v1/assistant/threads/:id", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      state.threads = state.threads.filter(({ id }) => id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    ...onboarding.handlers,
  ];
  return { state, handlers, change };
}

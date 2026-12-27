import { AiModelListSchema, AiUsageSchema, DataSourceOverviewSchema, IndicatorOverviewSchema, IndicatorSchema, IndicatorValueSchema, PROBLEM_CODES, RecordIndicatorSchema, type AiModelList, type AiUsage, type DataSourceOverview, type IndicatorValue, type RecordIndicator } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { assistantHandlers } from "./assistant-handlers";
import { fixture } from "./fixtures";
import { problem, readMutation } from "./problems";

export type Model = AiModelList["items"][number];
type InitialModel = Omit<Model, "use" | "hasConsent">;

/** What `onboardingHandlers` says is in use. */
export const FIRST_AI = { id: "contoh-ai", name: "Contoh AI", notice: null };
export const SECOND_AI = { id: "openai", name: "AI Kedua", notice: "Paket gratisnya memakai isi permintaan untuk melatih model." };

export const makeModel = (overrides: Partial<InitialModel> = {}): InitialModel => ({
  provider: FIRST_AI, id: "contoh-1", name: "Contoh 1", isDefault: false, obstacle: null,
  prices: { currency: "USD", input: "2", cachedInput: "0.1", output: "10", checkedOn: "2026-12-24" },
  typicalCost: "350", evaluation: { status: "passed", judgedOn: "2026-12-24" }, ...overrides,
});
export const MODELS = [makeModel({ isDefault: true }), makeModel({ id: "contoh-2", name: "Contoh 2" }), makeModel({ provider: SECOND_AI, id: "kedua-1", name: "Kedua 1" })];

const NO_SOURCES: DataSourceOverview = { providers: [], prices: { trackedCount: 0, outdated: [], held: [] } };
const receivedAt = "2026-12-24T03:00:00.000Z";

type InitialState = NonNullable<Parameters<typeof assistantHandlers>[0]> & {
  models?: InitialModel[];
  usage?: Partial<AiUsage>;
  sources?: DataSourceOverview;
  indicators?: IndicatorValue[];
};

/** Everything behind the settings pages but the account. `state` shows what was saved. */
export function settingsHandlers({ models = MODELS, usage, sources = NO_SOURCES, indicators = [], ...rest }: InitialState = {}) {
  const assistant = assistantHandlers(rest);
  const state = Object.assign(assistant.state, { indicators: [...indicators], recordedIndicators: [] as RecordIndicator[] });
  const isAllowed = ({ provider }: InitialModel) => state.onboarding.consents.some((consent) => consent.type === "ai_processing" && consent.provider === provider.id && consent.granted);

  const listModels = (): AiModelList => {
    const { aiModel, aiBackupModel } = state.settings;
    const isIt = (model: InitialModel, choice: typeof aiModel) => choice?.id === model.id && choice.provider === model.provider.id;
    return fixture(AiModelListSchema, { items: models.map((model) => ({
      ...model, hasConsent: isAllowed(model),
      use: (aiModel === null ? model.isDefault : isIt(model, aiModel)) ? "main" as const : isIt(model, aiBackupModel) ? "backup" as const : null,
    })) });
  };

  const handlers: HttpHandler[] = [
    http.get("*/v1/ai/models", () => HttpResponse.json(listModels())),
    http.get("*/v1/ai/usage", () => {
      const main = models.find((_, index) => listModels().items[index]!.use === "main")!;
      const { limit, used } = { ...state.budget, limit: state.settings.monthlyAiBudget };
      return HttpResponse.json(fixture(AiUsageSchema, {
        month: "2026-12", obstacle: !state.settings.aiEnabled ? "turned_off" : isAllowed(main) ? null : "no_consent",
        model: { provider: { id: main.provider.id, name: main.provider.name }, id: main.id, name: main.name },
        budget: { limit, used, uncertain: "0", remaining: String(Math.max(0, Number(limit) - Number(used))) },
        estimate: { typical: "350", isMeasured: false, maximum: "1500" }, idrPerUsd: "21000", byModel: [], ...usage,
      }));
    }),
    http.get("*/v1/data-sources", () => HttpResponse.json(fixture(DataSourceOverviewSchema, sources))),
    http.get("*/v1/indicators", () => HttpResponse.json(fixture(IndicatorOverviewSchema, { items: IndicatorSchema.options.map((indicator) => {
      const latest = state.indicators.find((value) => value.indicator === indicator) ?? null;
      return { indicator, latest, status: latest === null ? "missing" as const : latest.date < "2026-10-01" ? "stale" as const : "valid" as const };
    }) }))),
    http.post("*/v1/indicators", async ({ request }) => {
      const input = await readMutation(request, RecordIndicatorSchema);
      if (input instanceof Response) return input;
      state.recordedIndicators.push(input);
      const value = fixture(IndicatorValueSchema, { ...input, version: 1, receivedAt });
      state.indicators = [value, ...state.indicators.filter(({ indicator }) => indicator !== input.indicator)];
      return HttpResponse.json(value, { status: 201 });
    }),
    ...assistant.handlers,
  ];
  return { state, handlers };
}

/** For what a test does not expect to be asked. */
export const refuse = (path: string) => http.get(path, ({ request }) => problem(request, 400, PROBLEM_CODES.validationError, "Ditolak."));

import { describe, expect, it } from "vitest";

import { AiConfigSchema } from "./config.js";
import { AI_MODELS, AI_PROVIDERS, findModel, type AiProviderId } from "./models.js";
import { createAiProvider } from "./providers/index.js";

const KEY = "a-key-that-nobody-uses";
const read = (environment: Record<string, string>) => AiConfigSchema.safeParse(environment);

describe("the AI configuration", () => {
  it("uses the default of OpenAI, and stays off without a key", () => {
    const config = AiConfigSchema.parse({});
    expect(config).toEqual({ model: findModel("openai", AI_PROVIDERS.openai.defaultModel), idrPerUsd: "21000" });
    expect(createAiProvider(config)).toBeNull();
  });

  it("reads a line without a value as no line", () => {
    expect(AiConfigSchema.parse({ AI_PROVIDER: "", AI_MODEL: "", AI_IDR_PER_USD: "", OPENAI_API_KEY: "" })).toEqual(AiConfigSchema.parse({}));
  });

  it("switches to another model with one variable", () => {
    const config = AiConfigSchema.parse({ AI_PROVIDER: "openai", AI_MODEL: "gpt-6.2-sol", OPENAI_API_KEY: KEY });
    expect(config).toMatchObject({ model: { id: "gpt-6.2-sol" }, apiKey: KEY });
    expect(createAiProvider(config)?.id).toBe("openai");
  });

  it("takes another price of a dollar", () => {
    expect(AiConfigSchema.parse({ AI_IDR_PER_USD: "19500.5" }).idrPerUsd).toBe("19500.5");
  });

  it.each([
    ["a provider that it does not know", { AI_PROVIDER: "someone-else" }, "AI_PROVIDER"],
    ["a model that has no price", { AI_MODEL: "gpt-unknown" }, "AI_MODEL"],
    ["a dollar that costs next to nothing", { AI_IDR_PER_USD: "1840" }, "AI_IDR_PER_USD"],
    ["a dollar in the wrong notation", { AI_IDR_PER_USD: "21.000,75" }, "AI_IDR_PER_USD"],
    ["a key that is cut off", { OPENAI_API_KEY: "k3y-cut" }, "OPENAI_API_KEY"],
  ])("refuses %s without repeating it", (_what, environment, variable) => {
    const { error } = read(environment);
    expect(error?.issues.map(({ path }) => path.join("."))).toEqual([variable]);
    expect(JSON.stringify(error?.issues)).not.toContain(Object.values(environment)[0]);
  });
});

describe("the list of models", () => {
  it("has the default of every provider, and names each model once", () => {
    for (const [provider, { defaultModel }] of Object.entries(AI_PROVIDERS)) expect(findModel(provider as AiProviderId, defaultModel)).toBeDefined();
    const names = AI_MODELS.map(({ provider, id }) => `${provider}/${id}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(AI_MODELS.map((model) => [model.id, model] as const))("keeps %s within what a job allows, at a known price", (_id, { prices, limits, timeoutMs, options }) => {
    for (const price of [prices.input, prices.cachedInput, prices.cacheWrite, prices.output]) expect(price).toMatch(/^\d+(\.\d+)?$/);
    expect(prices.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Longer requests cost more than the prices in the list.
    expect(limits.inputTokens).toBeLessThan(272_000);
    // The stage that explains has 90 seconds, and may have to ask twice.
    expect(timeoutMs).toBeLessThan(60_000);
    expect(options.store).toBe(false);
  });
});

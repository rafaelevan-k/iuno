import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { AiConfigSchema } from "./config.js";
import { AI_MODELS, AI_PROVIDERS, describeAiProvider, findModel } from "./models.js";
import { createAiProviders } from "./providers/index.js";

const KEY = "a-key-that-nobody-uses";
const SERVER = { AI_COMPATIBLE_BASE_URL: "https://ai.example.com/v1", AI_COMPATIBLE_API_KEY: KEY, AI_COMPATIBLE_MODEL: "vendor/model-1" };
const PRICES = { AI_COMPATIBLE_INPUT_PRICE: "0.27", AI_COMPATIBLE_OUTPUT_PRICE: "1.1" };

const read = (environment: Record<string, string>) => AiConfigSchema.safeParse(environment);
const parse = (environment: Record<string, string>) => AiConfigSchema.parse(environment);
const activeIn = (environment: Record<string, string>) => [...createAiProviders(parse(environment)).keys()];

describe("the AI configuration", () => {
  it("uses the default of OpenAI, and stays off without a key", () => {
    const config = parse({});
    expect(config).toEqual({ models: AI_MODELS, defaultModel: findModel("openai", AI_PROVIDERS.openai.defaultModel), apiKeys: {}, compatible: null, idrPerUsd: "21000" });
    expect(createAiProviders(config).size).toBe(0);
  });

  it("reads a line without a value as no line", () => {
    const names = ["AI_PROVIDER", "AI_MODEL", "AI_IDR_PER_USD", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "AI_COMPATIBLE_BASE_URL", "AI_COMPATIBLE_API_KEY", "AI_COMPATIBLE_MODEL", "AI_COMPATIBLE_INPUT_PRICE", "AI_COMPATIBLE_OUTPUT_PRICE", "AI_COMPATIBLE_STRICT_SCHEMA"];
    expect(parse(Object.fromEntries(names.map((name) => [name, ""])))).toEqual(parse({}));
  });

  it("switches to another model or provider with one variable", () => {
    expect(parse({ AI_MODEL: "gpt-6.2-sol" }).defaultModel).toMatchObject({ provider: "openai", id: "gpt-6.2-sol" });
    expect(parse({ AI_PROVIDER: "anthropic" }).defaultModel).toMatchObject({ provider: "anthropic", id: "claude-opus-5-6" });
    expect(parse({ AI_PROVIDER: "google", AI_MODEL: "gemini-4-neon" }).defaultModel).toMatchObject({ provider: "google", id: "gemini-4-neon" });
  });

  it("only has the providers that have a key", () => {
    expect(activeIn({ ANTHROPIC_API_KEY: KEY })).toEqual(["anthropic"]);
    expect(activeIn({ OPENAI_API_KEY: KEY, ANTHROPIC_API_KEY: KEY, GEMINI_API_KEY: KEY, ...SERVER })).toEqual(["openai", "anthropic", "google", "compatible:ai.example.com"]);
  });

  it("starts without the key of the provider that it uses", () => {
    const environment = { AI_PROVIDER: "anthropic", OPENAI_API_KEY: KEY };
    expect(parse(environment).defaultModel.provider).toBe("anthropic");
    expect(activeIn(environment)).toEqual(["openai"]);
  });

  it("takes another price of a dollar", () => {
    expect(parse({ AI_IDR_PER_USD: "19500.5" }).idrPerUsd).toBe("19500.5");
  });

  it.each([
    ["a provider that it does not know", { AI_PROVIDER: "someone-else" }, "AI_PROVIDER"],
    ["a model that has no price", { AI_MODEL: "gpt-unknown" }, "AI_MODEL"],
    ["a model of another provider", { AI_MODEL: "claude-opus-5-6" }, "AI_MODEL"],
    ["a dollar that costs next to nothing", { AI_IDR_PER_USD: "1840" }, "AI_IDR_PER_USD"],
    ["a dollar in the wrong notation", { AI_IDR_PER_USD: "21.000,75" }, "AI_IDR_PER_USD"],
    ["a key that is cut off", { OPENAI_API_KEY: "k3y-cut" }, "OPENAI_API_KEY"],
    ["another key that is cut off", { GEMINI_API_KEY: "k3y-cut" }, "GEMINI_API_KEY"],
    ["an address without encryption", { AI_COMPATIBLE_BASE_URL: "http://ai.example.com/v1", AI_COMPATIBLE_MODEL: "m" }, "AI_COMPATIBLE_BASE_URL"],
    ["an address with a password", { AI_COMPATIBLE_BASE_URL: "https://me:s3cret@ai.example.com/v1", AI_COMPATIBLE_MODEL: "m" }, "AI_COMPATIBLE_BASE_URL"],
    ["an address with a key behind it", { AI_COMPATIBLE_BASE_URL: "https://ai.example.com/v1?key=s3cret", AI_COMPATIBLE_MODEL: "m" }, "AI_COMPATIBLE_BASE_URL"],
    ["an address without a name", { AI_COMPATIBLE_BASE_URL: "https://[2001:db8::1]/v1", AI_COMPATIBLE_MODEL: "m" }, "AI_COMPATIBLE_BASE_URL"],
    ["something that is no address", { AI_COMPATIBLE_BASE_URL: "ai.example.com/v1", AI_COMPATIBLE_MODEL: "m" }, "AI_COMPATIBLE_BASE_URL"],
    ["a server without a model", { AI_COMPATIBLE_BASE_URL: "https://ai.example.com/v1" }, "AI_COMPATIBLE_MODEL"],
    ["a price in the wrong notation", { AI_COMPATIBLE_INPUT_PRICE: "0,27" }, "AI_COMPATIBLE_INPUT_PRICE"],
    ["a choice for a server that is not there", { AI_PROVIDER: "compatible" }, "AI_COMPATIBLE_BASE_URL"],
  ])("refuses %s without repeating it", (_what, environment, variable) => {
    const { error } = read(environment as unknown as Record<string, string>);
    expect(error?.issues.map(({ path }) => path.join("."))).toEqual([variable]);
    const [value] = Object.values(environment);
    if (value !== "compatible") expect(JSON.stringify(error?.issues)).not.toContain(value);
  });
});

describe("a compatible server", () => {
  it("is named after its address, and has one model", () => {
    const { models, defaultModel, compatible } = parse({ AI_PROVIDER: "compatible", ...SERVER, ...PRICES });
    expect(models).toHaveLength(AI_MODELS.length + 1);
    expect(compatible).toMatchObject({ baseUrl: "https://ai.example.com/v1", apiKey: KEY, model: defaultModel });
    expect(defaultModel).toMatchObject({
      provider: "compatible:ai.example.com", id: "vendor/model-1", capabilities: [],
      // Nobody knows what its cache saves, so it counts as nothing.
      prices: { input: "0.27", cachedInput: "0.27", cacheWrite: "0.27", output: "1.1", checkedOn: null },
    });
  });

  it.each([{}, { AI_COMPATIBLE_INPUT_PRICE: "0.27" }, { AI_COMPATIBLE_OUTPUT_PRICE: "0" }])("has no price until both are written down", (prices) => {
    expect(parse({ ...SERVER, ...prices }).compatible?.model.prices).toBeNull();
  });

  it("may cost nothing, when that is written down", () => {
    expect(parse({ ...SERVER, AI_COMPATIBLE_INPUT_PRICE: "0", AI_COMPATIBLE_OUTPUT_PRICE: "0" }).compatible?.model.prices).toMatchObject({ input: "0", output: "0" });
  });

  it("is only held to a schema when that is written down", () => {
    expect(parse({ ...SERVER, AI_COMPATIBLE_STRICT_SCHEMA: "true" }).compatible?.model.capabilities).toEqual(["strict_schema"]);
  });

  it("stays off without a key, and does not stop the rest", () => {
    const withoutKey = { AI_COMPATIBLE_BASE_URL: SERVER.AI_COMPATIBLE_BASE_URL, AI_COMPATIBLE_MODEL: SERVER.AI_COMPATIBLE_MODEL };
    expect(activeIn({ ...withoutKey, OPENAI_API_KEY: KEY })).toEqual(["openai"]);
    // Its model is still in the list, so that the app can say what is missing.
    expect(parse(withoutKey).models.at(-1)?.id).toBe("vendor/model-1");
  });

  it.each(["http://localhost:11434/v1", "http://127.0.0.1:11434/v1", "http://[::1]:11434/v1"])("needs no key on this computer: %s", (url) => {
    expect(activeIn({ AI_COMPATIBLE_BASE_URL: url, AI_COMPATIBLE_MODEL: "gemma4:12b" })).toEqual(["compatible:localhost"]);
  });
});

describe("the list of models", () => {
  it("has the default of every provider, and names each model once", () => {
    for (const [provider, { defaultModel }] of Object.entries(AI_PROVIDERS)) expect(findModel(provider, defaultModel)).toBeDefined();
    const names = AI_MODELS.map(({ provider, id }) => `${provider}/${id}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(AI_MODELS.map((model) => [model.id, model] as const))("keeps %s within what a job allows, at a known price", (_id, { prices, limits, timeoutMs, options }) => {
    for (const price of [prices.input, prices.cachedInput, prices.cacheWrite, prices.output]) expect(price).toMatch(/^\d+(\.\d+)?$/);
    expect(prices.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Longer requests cost more than the prices in the list. The first to do so is Claude Haiku.
    expect(limits.inputTokens).toBeLessThan(100_000);
    // The stage that explains has 90 seconds, and may have to ask twice.
    expect(timeoutMs).toBeLessThan(60_000);
    expect(options.store).toBe(false);
  });
});

describe("the documents", () => {
  const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

  it("have the prices that are counted with", () => {
    const written = (price: string) => (/\.\d$/.test(price) ? `${price}0` : price).replace(".", ",");
    const document = read("docs/ai-providers.md");
    for (const { id, prices: { input, cachedInput, cacheWrite, output } } of AI_MODELS) {
      expect(document).toContain(`| \`${id}\` | ${[input, cachedInput, cacheWrite, output].map(written).join(" | ")} |`);
    }
    expect(document).toContain(`diperiksa ${new Date(AI_MODELS[0]!.prices.checkedOn!).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`);
  });

  it("name every variable, and the example can be used as it is", () => {
    const example = read(".env.example");
    const lines = Object.fromEntries([...example.matchAll(/^(AI_\w+|(?:OPENAI|ANTHROPIC|GEMINI)_API_KEY)=(.*?)\r?$/gm)].map(([, name, value]) => [name!, value!]));
    expect(Object.keys(lines).sort()).toEqual([
      "AI_COMPATIBLE_API_KEY", "AI_COMPATIBLE_BASE_URL", "AI_COMPATIBLE_INPUT_PRICE", "AI_COMPATIBLE_MODEL", "AI_COMPATIBLE_OUTPUT_PRICE", "AI_COMPATIBLE_STRICT_SCHEMA",
      "AI_IDR_PER_USD", "AI_MODEL", "AI_PROVIDER", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY",
    ]);
    expect(parse(lines)).toEqual(parse({}));
  });
});

describe("what a provider is called", () => {
  it.each([
    ["openai", "OpenAI"],
    ["google", "Google Gemini"],
    ["compatible:openrouter.ai", "openrouter.ai"],
    ["compatible:localhost", "Model di komputer ini"],
    // Somebody who was removed since, but still has a consent in the list.
    ["gone", "gone"],
  ])("%s is %s", (id, name) => {
    expect(describeAiProvider(id)).toMatchObject({ id, name });
  });

  it("comes with a warning where data may be used for something else", () => {
    expect(describeAiProvider("google").notice).toContain("paket gratis");
    expect(describeAiProvider("compatible:openrouter.ai").notice).toContain("openrouter.ai");
    expect(["openai", "anthropic", "compatible:localhost"].map((id) => describeAiProvider(id).notice)).toEqual([null, null, null]);
  });
});

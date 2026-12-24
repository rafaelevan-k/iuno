import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sources = readdirSync(new URL(".", import.meta.url), { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
  .map((path) => ({ path: path.replaceAll("\\", "/"), text: readFileSync(new URL(path.replaceAll("\\", "/"), import.meta.url), "utf8") }));

describe("the libraries of providers", () => {
  it("are only known to the adapters", () => {
    const users = sources.filter(({ text }) => /from "(openai|@anthropic-ai\/|@google\/)/.test(text)).map(({ path }) => path);
    expect(users.sort()).toEqual(["providers/anthropic.ts", "providers/compatible.ts", "providers/openai.ts"]);
  });

  it.each([
    ["openai", "export function createOpenAiProvider({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {"],
    ["anthropic", "export function createAnthropicProvider({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {"],
    ["google", "export function createGoogleProvider({ apiKey, fetch = globalThis.fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {"],
    ["compatible", "export function createCompatibleProvider({ baseUrl, apiKey, model: { provider: id }, fetch }: CompatibleServer & Readonly<{ fetch?: typeof globalThis.fetch }>): AiProvider {"],
  ])("do not show in what the adapter of %s offers", (name, offer) => {
    const { text } = sources.find(({ path }) => path === `providers/${name}.ts`)!;
    expect(text.split(/\r?\n/).filter((line) => line.startsWith("export "))).toEqual([offer]);
  });
});

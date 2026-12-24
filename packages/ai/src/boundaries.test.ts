import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sources = readdirSync(new URL(".", import.meta.url), { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
  .map((path) => ({ path: path.replaceAll("\\", "/"), text: readFileSync(new URL(path.replaceAll("\\", "/"), import.meta.url), "utf8") }));

describe("the libraries of providers", () => {
  it("are only known to the adapters", () => {
    const users = sources.filter(({ text }) => /from "openai/.test(text)).map(({ path }) => path);
    expect(users).toEqual(["providers/openai.ts"]);
  });

  it("do not show in what an adapter offers", () => {
    const { text } = sources.find(({ path }) => path === "providers/openai.ts")!;
    const exported = text.split(/\r?\n/).filter((line) => line.startsWith("export "));
    expect(exported).toEqual(["export function createOpenAiProvider({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {"]);
  });
});

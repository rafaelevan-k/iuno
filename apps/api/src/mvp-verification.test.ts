import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const urlOf = (path: string) => new URL(`../../../${path}`, import.meta.url);
const read = (path: string) => readFileSync(urlOf(path), "utf8");

describe("docs/mvp-verification.md", () => {
  const [, ...sections] = read("docs/mvp-verification.md").split(/^### /m);
  const requirements = sections.map((section) => {
    const [body = ""] = section.split(/^## /m);
    return {
      id: body.split(" ")[0] ?? "",
      status: body.match(/^\*\*Status:\*\* (.+)$/m)?.[1] ?? "",
      gap: body.match(/^\*\*Belum:\*\* (.+)$/m)?.[1] ?? "",
      tests: [...body.matchAll(/^- `([^`]+\.(?:test|spec)\.tsx?)`(?:: (.+))?$/gm)].map(([, file = "", names = ""]) => ({ file, names: [...names.matchAll(/"([^"]+)"/g)].map(([, name = ""]) => name) })),
    };
  });

  it("has every requirement, story, and condition of the PRD once", () => {
    const prd = read("docs/Iuno_Investment_Assistant_PRD_v1.0.md");
    const [, done = ""] = prd.split(/^## 26\. .*$/m);
    const conditions = [...(done.split(/^## /m)[0] ?? "").matchAll(/^- /gm)].map((_match, index) => `DoD-${index + 1}`);
    const wanted = [...[...prd.matchAll(/^\| (FR-\d{3}) /gm), ...prd.matchAll(/^### (US-\d{2}) /gm)].map(([, id = ""]) => id), ...conditions];
    expect(wanted).toHaveLength(27 + 4 + 8);
    expect(requirements.map(({ id }) => id)).toEqual(wanted);
  });

  it.each(requirements)("has proof for $id, and says what is missing", ({ status, gap, tests }) => {
    expect(["Terbukti", "Sebagian", "Belum"]).toContain(status);
    expect(gap !== "").toBe(status !== "Terbukti");
    if (status !== "Belum") expect(tests.flatMap(({ names }) => names)).not.toEqual([]);
  });

  it("names only tests that are there", () => {
    const missing = requirements.flatMap(({ tests }) => tests).flatMap(({ file, names }) => {
      if (!existsSync(urlOf(file))) return [file];
      const source = read(file);
      return names.filter((name) => !source.includes(`"${name}"`)).map((name) => `${file}: ${name}`);
    });
    expect(missing).toEqual([]);
  });
});

describe("the code", () => {
  it("talks to nobody who could trade", () => {
    const folders = ["apps/api/src", "apps/web", ...readdirSync(urlOf("packages")).map((name) => `packages/${name}/src`)];
    const files = folders.flatMap((folder) => readdirSync(urlOf(folder), { recursive: true, encoding: "utf8" }).map((name) => `${folder}/${name}`))
      .filter((path) => /\.tsx?$/.test(path) && !/node_modules|\.next|\/dist\/|\/test(?:ing)?\/|\.test\.|\.d\.ts$/.test(path));
    expect(files.length).toBeGreaterThan(300);
    const hosts = new Set(files.flatMap((path) => [...read(path).matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/g)].map(([, host = ""]) => host)));
    // Models, prices, and the pages that explain their terms. Whoever adds another one has to look at what it can do.
    expect([...hosts].sort()).toEqual(["ai.google.dev", "api.anthropic.com", "api.openai.com", "developers.openai.com", "eodhd.com", "generativelanguage.googleapis.com", "openrouter.ai", "platform.claude.com"]);
  });
});

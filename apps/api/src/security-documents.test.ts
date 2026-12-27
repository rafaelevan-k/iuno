import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const urlOf = (path: string) => new URL(`../../../${path}`, import.meta.url);
const read = (path: string) => readFileSync(urlOf(path), "utf8");

describe("docs/threat-model.md", () => {
  const [, ...sections] = read("docs/threat-model.md").split(/^### /m);
  const threats = sections.map((section) => {
    const part = (name: string) => section.split(`**${name}:**`)[1]?.split(/^(?:\*\*|#)/m)[0] ?? "";
    return {
      name: section.split("\n")[0] ?? "",
      level: part("Tingkat").trim().split("\n")[0] ?? "",
      mitigations: [...part("Mitigasi").matchAll(/^- /gm)].length,
      tests: [...part("Test").matchAll(/^- `([^`]+)`: (.+)$/gm)].flatMap(([, file = "", names = ""]) => [...names.matchAll(/"([^"]+)"/g)].map(([, name = ""]) => ({ file, name }))),
    };
  });

  it("says how bad each threat is, and what is done about it", () => {
    expect(threats.length).toBeGreaterThan(15);
    for (const { name, level, mitigations } of threats) {
      expect(["tinggi", "sedang", "rendah"], name).toContain(level);
      expect(mitigations, name).toBeGreaterThan(0);
    }
  });

  it.each(threats.filter(({ level }) => level === "tinggi"))("has a test for: $name", ({ tests }) => {
    expect(tests).not.toEqual([]);
  });

  it("names only tests that are there", () => {
    const missing = threats.flatMap(({ tests }) => tests).filter(({ file, name }) => !existsSync(urlOf(file)) || !read(file).includes(`"${name}"`));
    expect(missing).toEqual([]);
  });
});

describe(".env.example", () => {
  const variables = [...read(".env.example").matchAll(/^([A-Z][A-Z0-9_]*)=(.*?)\r?$/gm)].map(([, name = "", value = ""]) => ({ name, value }));
  // An address counts when a password or token can be in it.
  const secrets = variables.filter(({ name }) => /_KEYS?$|_SECRET$|_TOKEN$|_DSN$|^DATABASE_.*URL$|^REDIS_URL$/.test(name));

  it("has no secret filled in, and tells how to replace each one", () => {
    expect(secrets.length).toBeGreaterThan(15);
    const document = read("docs/secrets.md");
    for (const { name, value } of secrets) {
      expect(value.replace(/^postgresql:\/\/postgres(?:\.your-project-ref)?:URL_ENCODED_PASSWORD@[\w.-]+:\d+\/postgres\?sslmode=require$/, ""), name).toBe("");
      // Once in the table, and once with its steps.
      expect(document.split(`\`${name}\``).length - 1, name).toBeGreaterThan(1);
    }
  });

  it("tells of every variable that the configuration reads", () => {
    const known = new Set(variables.map(({ name }) => name));
    const source = read("packages/config/src/api.ts");
    const names = [...source.matchAll(/^ {2}([A-Z][A-Z0-9_]+): /gm)].map(([, name = ""]) => name);
    expect(names.length).toBeGreaterThan(30);
    const setByTheHost = ["NODE_ENV", "VERCEL_ENV", "VERCEL_GIT_COMMIT_SHA"];
    expect(names.filter((name) => !known.has(name) && !setByTheHost.includes(name))).toEqual([]);
  });
});

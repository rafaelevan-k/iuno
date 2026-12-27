import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createTestDatabase, seedEverythingOfUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const runbooks = readdirSync(join(root, "docs/runbooks")).filter((name) => name !== "README.md").map((name) => `docs/runbooks/${name}`);
const documents = [...runbooks, "docs/runbooks/README.md", "docs/backup.md"].map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
const blocksOf = (text: string, language: string) => [...text.matchAll(new RegExp(`^( *)\`\`\`${language}\\n([\\s\\S]*?)^ *\`\`\``, "gm"))].map(([, , block = ""]) => block);
const anchorsOf = (path: string) => [...readFileSync(path, "utf8").matchAll(/^#+ (.+)$/gm)].map(([, title = ""]) => title.toLowerCase().replaceAll("`", "").replace(/[^\p{L}\p{N}\s_-]/gu, "").replaceAll(" ", "-"));

describe("the runbooks", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
    await seedEverythingOfUser(database.db);
  }, 60_000);
  afterAll(() => database?.close());

  it.each(documents.filter(({ path }) => runbooks.includes(path)))("say what is seen, what to check, what to do, and how to be sure: $path", ({ text }) => {
    for (const heading of ["Gejala", "Pemeriksaan", "Tindakan", "Verifikasi"]) expect(text).toContain(`\n## ${heading}\n`);
  });

  it.each(documents.flatMap(({ path, text }) => blocksOf(text, "sql").map((query, index) => ({ path, query, index }))))("have queries that work, and only read: $path, $index", async ({ query }) => {
    expect(query).toMatch(/^\s*select\b/);
    expect(query).not.toMatch(/\b(?:insert|update|delete|alter|drop|truncate|grant)\b(?! *')/i);
    await expect(database.db.execute(sql.raw(query))).resolves.toBeDefined();
  });

  it("name only commands and pages that are there", () => {
    const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    const commands = documents.flatMap(({ text }) => [...text.matchAll(/\bpnpm ([a-z][a-z:-]+)/g)].map(([, name = ""]) => name));
    expect(commands.length).toBeGreaterThan(15);
    expect(commands.filter((name) => !(name in scripts))).toEqual([]);

    const links = documents.flatMap(({ path, text }) => [...text.matchAll(/\]\((?!https?:)([^)#]*)(?:#([^)]*))?\)/g)].map(([, target = "", anchor]) => ({ from: path, file: target === "" ? join(root, path) : join(root, dirname(path), target), anchor })));
    expect(links.length).toBeGreaterThan(20);
    expect(links.filter(({ file, anchor }) => !existsSync(file) || (anchor !== undefined && !anchorsOf(file).includes(anchor)))).toEqual([]);
  });
});

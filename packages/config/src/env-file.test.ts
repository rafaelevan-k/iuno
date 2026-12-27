import { parseEnv } from "node:util";

import { describe, expect, it } from "vitest";

import { fillInEnvironment } from "./env-file.js";

describe("filling in an environment file", () => {
  it.each([
    ["fills in the empty line of .env.example", "A=1\nKEY=\nB=2\n", "A=1\nKEY=new\nB=2\n"],
    ["fills in a line that is written in another way", "export KEY = \"\"\nB=2", "KEY=new\nB=2"],
    ["leaves a comment about it alone", "# KEY=\n", "# KEY=\nKEY=new\n"],
    ["adds a line when there is none", "A=1", "A=1\nKEY=new\n"],
    ["leaves a longer name alone", "KEY_OLD=1\n", "KEY_OLD=1\nKEY=new\n"],
  ])("%s", (_case, text, expected) => {
    expect(fillInEnvironment(text, { KEY: "new" })).toBe(expected);
    expect(parseEnv(expected)).toMatchObject({ KEY: "new" });
  });

  it("takes every value as it is", () => {
    const url = "postgresql://iuno_api.abc:a$&b$1@db.example.com:6543/postgres?sslmode=require";
    expect(parseEnv(fillInEnvironment("API=\nB=2\n", { API: url, WORKER: "x" }) ?? "")).toEqual({ API: url, B: "2", WORKER: "x" });
  });

  it("changes nothing when one of the values is in use", () => {
    expect(fillInEnvironment("KEY=old\n", { KEY: "new" })).toBeUndefined();
    expect(fillInEnvironment("KEY=\"old\"\n", { OTHER: "new", KEY: "new" })).toBeUndefined();
  });
});

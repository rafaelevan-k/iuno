import { describe, expect, it } from "vitest";

import { describeError, safeFile, safeFunction } from "./errors.js";
import { findSecrets, SECRETS } from "./testing/secrets.js";

describe("an error in a log", () => {
  it("tells its kind, its code, and where it happened, but not its message", () => {
    const error = Object.assign(new RangeError(`Cannot convert ${SECRETS.income} to a BigInt`), { code: "ERR_BIGINT" });
    const description = describeError(error);
    expect(description).toMatchObject({ errorType: "RangeError", errorCode: "ERR_BIGINT" });
    expect(description.stack[0]).toMatch(/\(packages\/telemetry\/src\/errors\.test\.ts:\d+:\d+\)$/);
    expect(findSecrets(JSON.stringify(description))).toEqual([]);
  });

  it("finds the code of the database behind a failed query", () => {
    const answer = Object.assign(new Error(`Key (email)=(${SECRETS.email}) already exists.`), { code: "23505" });
    expect(describeError(new Error(`Failed query: insert … params: ${SECRETS.email}`, { cause: answer }))).toMatchObject({ errorType: "Error", errorCode: "23505" });
  });

  it("is not fooled by a message with lines of its own", () => {
    const { stack } = describeError(new Error(`Gaji\n    at ${SECRETS.name} (/apps/${SECRETS.income}.js:1:2)\n${SECRETS.journal}`));
    expect(stack.length).toBeGreaterThan(0);
    expect(findSecrets(stack.join("\n"))).toEqual([]);
  });

  it("does not run around in circles, and takes anything that can be thrown", () => {
    const loop = new Error("a");
    loop.cause = loop;
    expect(describeError(loop).errorCode).toBeUndefined();
    for (const thrown of [undefined, null, SECRETS.journal, 17, { amount: SECRETS.income }]) expect(describeError(thrown)).toEqual({ errorType: "NotAnError", errorCode: undefined, stack: [] });
  });

  it("does not believe a name or a code that looks like a value", () => {
    expect(describeError(Object.assign(new Error("a"), { name: SECRETS.name, code: SECRETS.income }))).toMatchObject({ errorType: "Error", errorCode: undefined });
  });
});

describe("a place in the code", () => {
  it("does not tell in whose folder the project is", () => {
    expect(safeFile("file:///home/rani/iuno/apps/api/src/app.ts")).toBe("apps/api/src/app.ts");
    expect(safeFile("C:\\Users\\Rani\\iuno\\packages\\db\\dist\\client.js")).toBe("packages/db/dist/client.js");
    expect(safeFile("https://iuno.example.com/_next/static/chunks/a1.js?dpl=1")).toBe("_next/static/chunks/a1.js");
    expect(safeFile("node:internal/process/task_queues")).toBe("node:internal/process/task_queues");
  });

  it("knows the @ of a package from the one of an email", () => {
    expect(safeFile("/srv/node_modules/.pnpm/@sentry+node@11.29.0/node_modules/@sentry/node/index.js")).toBe("node_modules/.pnpm/@sentry+node@11.29.0/node_modules/@sentry/node/index.js");
    expect(safeFile(`/srv/apps/${SECRETS.email}/index.js`)).toBeUndefined();
  });

  it("leaves out an address or a name that is not from the code", () => {
    expect(safeFile(`https://iuno.example.com/explore?search=${SECRETS.search}`)).toBeUndefined();
    expect(safeFunction("Jobs.run")).toBe("Jobs.run");
    expect(safeFunction(SECRETS.email)).toBeUndefined();
  });
});

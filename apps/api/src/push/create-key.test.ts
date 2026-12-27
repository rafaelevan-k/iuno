import { parseEnv } from "node:util";

import { readApiConfig } from "@iuno/config";
import { describe, expect, it } from "vitest";

import { addVapidKey, createVapidPrivateKey } from "./create-key.js";

describe("making the key for notifications", () => {
  const key = createVapidPrivateKey();

  it("makes a key that the API accepts, another one each time", () => {
    expect(readApiConfig({ VAPID_PRIVATE_KEY: key }).vapid).toMatchObject({ privateKey: key, publicKey: expect.stringMatching(/^B[A-Za-z0-9_-]{86}$/) as string });
    expect(createVapidPrivateKey()).not.toBe(key);
  });

  it.each([
    ["fills in the empty line of .env.example", "A=1\nVAPID_PRIVATE_KEY=\nB=2\n", `A=1\nVAPID_PRIVATE_KEY=${key}\nB=2\n`],
    ["fills in a line that is written in another way", "export VAPID_PRIVATE_KEY = \"\"\nB=2", `VAPID_PRIVATE_KEY=${key}\nB=2`],
    ["leaves a comment about it alone", "# VAPID_PRIVATE_KEY=\n", `# VAPID_PRIVATE_KEY=\nVAPID_PRIVATE_KEY=${key}\n`],
    ["adds a line when there is none", "A=1", `A=1\nVAPID_PRIVATE_KEY=${key}\n`],
  ])("%s", (_case, text, expected) => {
    expect(addVapidKey(text, key)).toBe(expected);
    expect(parseEnv(expected)).toMatchObject({ VAPID_PRIVATE_KEY: key });
  });

  it("never replaces a key that is in use", () => {
    expect(addVapidKey("VAPID_PRIVATE_KEY=old\n", key)).toBeUndefined();
    expect(addVapidKey("VAPID_PRIVATE_KEY=\"old\"\n", key)).toBeUndefined();
  });
});

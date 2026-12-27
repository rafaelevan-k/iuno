import { readApiConfig } from "@iuno/config";
import { expect, it } from "vitest";

import { createVapidPrivateKey } from "./create-key.js";

it("makes a key for notifications that the API accepts, another one each time", () => {
  const key = createVapidPrivateKey();
  expect(readApiConfig({ VAPID_PRIVATE_KEY: key }).vapid).toMatchObject({ privateKey: key, publicKey: expect.stringMatching(/^B[A-Za-z0-9_-]{86}$/) as string });
  expect(createVapidPrivateKey()).not.toBe(key);
});

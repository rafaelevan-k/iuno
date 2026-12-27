import { createDecipheriv, createECDH, hkdfSync, randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { NotificationTypeSchema, PushMessageSchema, type PushMessage } from "@iuno/contracts";
import { describe, expect, it, vi } from "vitest";

import { createVapidPrivateKey } from "./create-key.js";
import { createPushSender } from "./sender.js";

const vapid = readApiConfig({ VAPID_PRIVATE_KEY: createVapidPrivateKey(), VAPID_SUBJECT: "https://iuno.example" }).vapid!;

const browser = createECDH("prime256v1");
browser.generateKeys();
const auth = randomBytes(16);
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: browser.getPublicKey("base64url"), auth: auth.toString("base64url") };

/** What the browser makes of the encrypted body (RFC 8291). */
function decrypt(body: Uint8Array): string {
  const bytes = Buffer.from(body);
  const salt = bytes.subarray(0, 16);
  const sender = bytes.subarray(21, 21 + bytes.readUInt8(20));
  const encrypted = bytes.subarray(21 + sender.length);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), sender]);
  const secret = Buffer.from(hkdfSync("sha256", browser.computeSecret(sender), auth, info, 32));
  const key = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: nonce\0", 12));
  const decipher = createDecipheriv("aes-128-gcm", key, nonce).setAuthTag(encrypted.subarray(-16));
  const text = Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]);
  return text.subarray(0, text.lastIndexOf(2)).toString("utf8");
}

const answering = (status: number) => vi.fn<typeof fetch>(async () => new Response(status === 204 ? null : "Rp1.000.000", { status }));
const message: PushMessage = { category: "price_target", notificationId: randomUUID() };

describe("sending to the push service of a browser", () => {
  it.each(NotificationTypeSchema.options)("sends nothing but the category and the ID for %s", async (category) => {
    const request = answering(201);
    const notificationId = randomUUID();
    // What a careless caller could pass along.
    const row = { category, notificationId, title: "Target harga tercapai", message: "Harga Iuno Nusantara Rp9.000", instrumentId: randomUUID() };
    expect(await createPushSender(vapid, request)(subscription, row)).toBe("sent");

    const [, { body, headers } = {}] = request.mock.calls[0]!;
    const text = decrypt(body as Uint8Array);
    expect(JSON.parse(text)).toEqual({ category, notificationId });
    expect(PushMessageSchema.safeParse(JSON.parse(text)).success).toBe(true);
    // What the push service itself can see.
    expect(JSON.stringify(headers)).not.toMatch(new RegExp(`${category}|${notificationId}|Iuno Nusantara|9\\.000`));
  });

  it("proves who it is without giving away its key, and follows no redirect", async () => {
    const request = answering(201);
    await createPushSender(vapid, request)(subscription, message);
    const [address, options] = request.mock.calls[0]!;
    expect(address).toBe(subscription.endpoint);
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { TTL: 86_400, "Content-Encoding": "aes128gcm" } });
    const { Authorization: authorization } = options!.headers as Record<string, string>;
    expect(authorization).toContain(`k=${vapid.publicKey}`);
    expect(authorization).not.toContain(vapid.privateKey);
    const [, claims = ""] = /t=([^,]+)/.exec(authorization!)![1]!.split(".");
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://iuno.example" });
  });

  it.each([404, 410])("calls a browser gone after the answer %i", async (status) => {
    expect(await createPushSender(vapid, answering(status))(subscription, message)).toBe("gone");
  });

  it.each([
    [429, "PUSH_UNAVAILABLE", true], [500, "PUSH_UNAVAILABLE", true], [503, "PUSH_UNAVAILABLE", true],
    [400, "PUSH_REFUSED", false], [403, "PUSH_REFUSED", false], [413, "PUSH_REFUSED", false],
  ])("says whether trying again helps after the answer %i", async (status, code, retry) => {
    await expect(createPushSender(vapid, answering(status))(subscription, message)).rejects.toMatchObject({ code, retry, message: code });
  });

  it("tries again when there was no answer", async () => {
    const request = vi.fn<typeof fetch>(async () => { throw new TypeError("fetch failed"); });
    await expect(createPushSender(vapid, request)(subscription, message)).rejects.toMatchObject({ code: "PUSH_UNREACHABLE", retry: true, message: "PUSH_UNREACHABLE" });
  });
});

import { expect, it } from "vitest";
import { IPHONE, WINDOWS } from "@/test/security-handlers";
import { describeDevice } from "./device-name";

it.each([
  [WINDOWS, "Chrome di Windows"],
  [`${WINDOWS} Edg/143.0.0.0`, "Edge di Windows"],
  [IPHONE, "Safari di iPhone"],
  ["Mozilla/5.0 (Linux; Android 16; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36", "Samsung Internet di Android"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0", "Firefox di Mac"],
  ["Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0", "Firefox di Linux"],
  ["curl/8.5.0", "Perangkat tidak dikenal"],
  [null, "Perangkat tidak dikenal"],
])("reads %s", (userAgent, name) => expect(describeDevice(userAgent)).toBe(name));

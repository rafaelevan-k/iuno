import { createECDH } from "node:crypto";
import { parseEnv } from "node:util";

const NAME = "VAPID_PRIVATE_KEY";

export function createVapidPrivateKey(): string {
  const curve = createECDH("prime256v1");
  curve.generateKeys();
  // Node.js leaves out leading zeros.
  return Buffer.from(curve.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
}

/** The text of an environment file with this key in it; undefined when it has one already. */
export function addVapidKey(text: string, key: string): string | undefined {
  if (parseEnv(text)[NAME]) return undefined;
  const empty = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${NAME}[ \\t]*=.*$`, "m");
  if (empty.test(text)) return text.replace(empty, `${NAME}=${key}`);
  return `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${NAME}=${key}\n`;
}

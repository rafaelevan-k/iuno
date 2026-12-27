import { createECDH } from "node:crypto";

export function createVapidPrivateKey(): string {
  const curve = createECDH("prime256v1");
  curve.generateKeys();
  // Node.js leaves out leading zeros.
  return Buffer.from(curve.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
}

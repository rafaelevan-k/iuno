/**
 * Encryption of what stays on the device, with AES-GCM.
 *
 * What it does: nothing readable stands in the files of the browser or in its
 * developer tools, a changed or swapped row is noticed, and removing the key
 * makes everything that is left behind useless.
 *
 * What it does not do: the key lives in the same browser. It cannot be
 * exported by a script, but the browser itself keeps it on the disk without a
 * password. Whoever can use this browser profile can open Iuno and read along,
 * and so can a script that manages to run on this page. A lock on the device
 * is what protects against that.
 */
export type Sealed = { iv: Uint8Array<ArrayBuffer>; content: ArrayBuffer };

const AES = "AES-GCM";
const bytes = (text: string) => new TextEncoder().encode(text);

/** `false`: no script can ever read the key itself, ours included. */
export const createKey = () => crypto.subtle.generateKey({ name: AES, length: 256 }, false, ["encrypt", "decrypt"]);

/** `place` is where the row stands. It can only be opened there. */
export async function seal(key: CryptoKey, place: string, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, content: await crypto.subtle.encrypt({ name: AES, iv, additionalData: bytes(place) }, key, bytes(JSON.stringify(value))) };
}

export async function unseal(key: CryptoKey, place: string, { iv, content }: Sealed): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: AES, iv, additionalData: bytes(place) }, key, content)));
}

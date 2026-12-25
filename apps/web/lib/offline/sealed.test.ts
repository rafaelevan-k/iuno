import { expect, it } from "vitest";
import { createKey, seal, unseal } from "./sealed";

const SECRET = { thesis: "Rahasia", amount: "512500" };

it("opens only with its key, and only where it stood", async () => {
  const [key, other] = [await createKey(), await createKey()];
  const sealed = await seal(key, "drafts:one", SECRET);
  expect(await unseal(key, "drafts:one", sealed)).toEqual(SECRET);
  await expect(unseal(other, "drafts:one", sealed)).rejects.toThrow();
  await expect(unseal(key, "drafts:two", sealed)).rejects.toThrow();
});

it("shows nothing of the text, and never looks the same twice", async () => {
  const key = await createKey();
  const [first, second] = [await seal(key, "place", SECRET), await seal(key, "place", SECRET)];
  expect(new TextDecoder().decode(first.content)).not.toMatch(/Rahasia|512500/);
  expect(new Uint8Array(first.content)).not.toEqual(new Uint8Array(second.content));
});

it("notices a change", async () => {
  const key = await createKey();
  const sealed = await seal(key, "place", SECRET);
  const content = new Uint8Array(sealed.content.slice(0));
  content[0]! ^= 1;
  await expect(unseal(key, "place", { ...sealed, content: content.buffer })).rejects.toThrow();
});

it("has a key that no script can read", async () => {
  const key = await createKey();
  expect(key.extractable).toBe(false);
  await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
});

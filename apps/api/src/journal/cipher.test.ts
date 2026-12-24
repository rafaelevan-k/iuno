import { randomBytes, randomUUID } from "node:crypto";

import { EmotionSchema } from "@iuno/contracts";
import { describe, expect, it } from "vitest";

import { MissingKeyError } from "../text-cipher.js";
import { JournalCipher } from "./cipher.js";

const newKey = (version: number) => ({ version, key: randomBytes(32).toString("base64url") });
const entry = { id: randomUUID(), userId: randomUUID() };
const texts = { thesis: "Bunga turun, obligasi naik. 📈", expectation: "Naik 5% setahun", emotion: "calm" };

describe("journal cipher", () => {
  it("gives back exactly what it was given", () => {
    const cipher = new JournalCipher([newKey(1)]);
    for (const thesis of [texts.thesis, "", "x".repeat(31), "x".repeat(32), "x".repeat(5_000), "akhir\0\u0080", "\u0080\0\0"]) {
      const given = { ...texts, thesis };
      expect(cipher.open({ ...entry, ...cipher.seal(entry, given) })).toEqual(given);
    }
    const empty = { thesis: "Tesis", expectation: null, emotion: null };
    expect(cipher.seal(entry, empty)).toMatchObject({ expectation: null, emotion: null });
    expect(cipher.open({ ...entry, ...cipher.seal(entry, empty) })).toEqual(empty);
  });

  it("never encrypts the same text to the same result", () => {
    const cipher = new JournalCipher([newKey(1)]);
    expect(new Set(Array.from({ length: 20 }, () => cipher.seal(entry, texts).emotion)).size).toBe(20);
  });

  it("does not tell by the length which emotion it is", () => {
    const cipher = new JournalCipher([newKey(1)]);
    expect(new Set(EmotionSchema.options.map((emotion) => cipher.seal(entry, { ...texts, emotion }).emotion!.length)).size).toBe(1);
  });

  it("refuses a text that was changed or belongs elsewhere", () => {
    const cipher = new JournalCipher([newKey(1)]);
    const sealed = cipher.seal(entry, texts);
    const changed = sealed.thesis.slice(0, 30) + (sealed.thesis[30] === "A" ? "B" : "A") + sealed.thesis.slice(31);
    expect(() => cipher.open({ ...entry, ...sealed, thesis: changed })).toThrow();
    expect(() => cipher.open({ ...entry, ...sealed, thesis: sealed.expectation! })).toThrow();
    expect(() => cipher.open({ ...entry, ...sealed, id: randomUUID() })).toThrow();
    expect(() => cipher.open({ ...entry, ...sealed, userId: randomUUID() })).toThrow();
    expect(() => new JournalCipher([newKey(1)]).open({ ...entry, ...sealed })).toThrow();
  });

  it("encrypts with the newest key and still opens what older ones encrypted", () => {
    const [first, second, tenth] = [newKey(1), newKey(2), newKey(10)];
    const old = new JournalCipher([first]).seal(entry, texts);
    const both = new JournalCipher([tenth, first, second]);
    expect(both.keyVersion).toBe(10);
    expect(both.open({ ...entry, ...old })).toEqual(texts);
    const renewed = both.seal(entry, texts);
    expect(renewed.keyVersion).toBe(10);
    expect(new JournalCipher([tenth]).open({ ...entry, ...renewed })).toEqual(texts);
    expect(() => new JournalCipher([tenth]).open({ ...entry, ...old })).toThrow(MissingKeyError);
  });
});

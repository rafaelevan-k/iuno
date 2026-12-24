import { randomBytes, randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { MissingKeyError } from "../text-cipher.js";
import { AssistantCipher } from "./cipher.js";

const newKey = (version: number) => ({ version, key: randomBytes(32).toString("base64url") });
const [first, second] = [newKey(1), newKey(2)];
const message = { id: randomUUID(), userId: randomUUID() };

describe("assistant cipher", () => {
  it("only opens a text where it belongs", () => {
    const cipher = new AssistantCipher([first]);
    const question = cipher.seal(message, "question", "Apakah dana daruratku cukup?");
    const stored = { ...message, keyVersion: 1 };
    expect(cipher.open(stored, "question", question)).toBe("Apakah dana daruratku cukup?");
    expect(() => cipher.open(stored, "answer", question)).toThrow();
    expect(() => cipher.open({ ...stored, id: randomUUID() }, "question", question)).toThrow();
    expect(() => cipher.open({ ...stored, userId: randomUUID() }, "question", question)).toThrow();
  });

  it("keeps the key of the question for an answer that comes after a new key", () => {
    const both = new AssistantCipher([first, second]);
    const asked = { ...message, keyVersion: 1 };
    expect(new AssistantCipher([first]).open(asked, "answer", both.seal(asked, "answer", "Cukup."))).toBe("Cukup.");
  });

  it("moves every text of a message to the newest key", () => {
    const old = new AssistantCipher([first]);
    const texts = { question: old.seal(message, "question", "Tanya"), sent: old.seal(message, "sent", "{}"), answer: null, keyVersion: 1 };
    const again = new AssistantCipher([first, second]).sealAgain({ ...message, ...texts });
    expect(again).toMatchObject({ keyVersion: 2, answer: null });
    const onlyNew = new AssistantCipher([second]);
    const moved = { ...message, keyVersion: 2 };
    expect([onlyNew.open(moved, "question", again.question), onlyNew.open(moved, "sent", again.sent!)]).toEqual(["Tanya", "{}"]);
    expect(() => onlyNew.open({ ...message, keyVersion: 1 }, "question", texts.question)).toThrow(MissingKeyError);
  });
});

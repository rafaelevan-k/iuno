import type { AssistantMessageRow, AssistantTexts } from "@iuno/db";

import { TextCipher } from "../text-cipher.js";

export type AssistantField = "question" | "sent" | "answer";
type MessageIdentity = Pick<AssistantMessageRow, "id" | "userId">;

const placeOf = ({ id, userId }: MessageIdentity, field: AssistantField) => `assistant_messages.${field}:${userId}:${id}`;

/** Encrypts what is said in a conversation. It uses the keys of the journal, whose entries can be part of it. */
export class AssistantCipher extends TextCipher {
  /** All texts of a message have the same key, so later ones take the key of its question. */
  seal(message: MessageIdentity & { keyVersion?: number }, field: AssistantField, text: string): string {
    return this.sealText(placeOf(message, field), text, message.keyVersion ?? this.keyVersion);
  }

  open(message: MessageIdentity & { keyVersion: number }, field: AssistantField, sealed: string): string {
    return this.openText(placeOf(message, field), sealed, message.keyVersion);
  }

  /** The same texts with the newest key. */
  sealAgain({ keyVersion, question, sent, answer, ...message }: MessageIdentity & AssistantTexts): AssistantTexts {
    const again = (field: AssistantField, sealed: string) => this.seal(message, field, this.open({ ...message, keyVersion }, field, sealed));
    return {
      question: again("question", question),
      sent: sent === null ? null : again("sent", sent),
      answer: answer === null ? null : again("answer", answer),
      keyVersion: this.keyVersion,
    };
  }
}

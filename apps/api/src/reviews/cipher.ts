import type { OutcomeReviewRow } from "@iuno/db";

import { TextCipher } from "../text-cipher.js";

type ReviewIdentity = Pick<OutcomeReviewRow, "id" | "userId">;
type SealedLesson = { lesson: string; keyVersion: number };

const placeOf = ({ id, userId }: ReviewIdentity) => `outcome_reviews.lesson:${userId}:${id}`;

/** Encrypts what a user learned from a decision, with the keys of the journal. */
export class ReviewCipher extends TextCipher {
  seal(review: ReviewIdentity, lesson: string): SealedLesson {
    return { lesson: this.sealText(placeOf(review), lesson), keyVersion: this.keyVersion };
  }

  open({ lesson, keyVersion, ...review }: ReviewIdentity & SealedLesson): string {
    return this.openText(placeOf(review), lesson, keyVersion);
  }
}

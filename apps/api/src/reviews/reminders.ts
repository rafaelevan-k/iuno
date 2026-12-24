import { listUserIdsWithNewDueReviews, NotificationRepository, OutcomeReviewRepository, type IunoDatabase, type OutcomeReviewDetailRow } from "@iuno/db";

import { jakartaDateOf } from "../jakarta-time.js";
import { describeDay } from "../wording.js";

/** Never quotes the journal: a notification is not encrypted. */
function wordsFor(due: readonly OutcomeReviewDetailRow[]): { title: string; message: string } {
  const [first] = due;
  if (first === undefined || due.length > 1) {
    return { title: "Saatnya meninjau keputusanmu", message: `${due.length} keputusan sudah waktunya ditinjau. Lihat lagi alasannya, lalu catat apa yang kamu pelajari.` };
  }
  const about = first.instrument === null ? "" : ` tentang ${first.instrument.name}`;
  return { title: "Saatnya meninjau keputusanmu", message: `Keputusanmu${about} dijadwalkan untuk ditinjau pada ${describeDay(first.dueOn)}. Lihat lagi alasannya, lalu catat apa yang kamu pelajari.` };
}

/** Tells each user once about the reviews that are due. One that is moved to another day is announced again. */
export async function announceDueReviews(db: IunoDatabase, { traceId, signal, now = new Date() }: { traceId: string; signal?: AbortSignal; now?: Date }): Promise<void> {
  const today = jakartaDateOf(now);
  for (const userId of await listUserIdsWithNewDueReviews(db, today)) {
    if (signal?.aborted) return;
    await new OutcomeReviewRepository(db, userId).withReviewTransaction({ traceId, actorType: "system" }, async (reviews, transaction) => {
      const due = await reviews.listNewDue(today);
      if (due.length === 0) return;
      const [first] = due;
      await new NotificationRepository(transaction, userId).add({ type: "decision_review_due", instrumentId: due.length === 1 ? first?.instrument?.id ?? null : null, createdAt: now, ...wordsFor(due) });
      await reviews.markAnnounced(due.map(({ id }) => id));
    });
  }
}

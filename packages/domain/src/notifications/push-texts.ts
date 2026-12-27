/** What a reminder can be about. */
export type PushCategory = "price_target" | "stale_price" | "review_due" | "decision_review_due";

/**
 * What stands on the lock screen, where anybody can read it. These sentences are
 * all there is: nothing is ever filled in, so no amount, product, or advice can
 * end up in them. What it is about can be read in the app.
 */
export const PUSH_TEXTS: Readonly<Record<PushCategory, Readonly<{ title: string; body: string }>>> = {
  price_target: { title: "Ada kabar dari pantauanmu", body: "Buka Iuno untuk melihatnya." },
  stale_price: { title: "Ada data yang perlu diperbarui", body: "Buka Iuno untuk memperbaruinya." },
  review_due: { title: "Saatnya meninjau pantauanmu", body: "Buka Iuno untuk meninjaunya." },
  decision_review_due: { title: "Saatnya meninjau keputusanmu", body: "Buka Iuno untuk meninjaunya." },
};

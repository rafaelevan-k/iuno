export const BEHAVIOR_PAGE = "/behavior";
export const BEHAVIOR_TABS = { journal: "Jurnal", patterns: "Pola", reviews: "Tinjauan" } as const;
export type BehaviorTab = keyof typeof BEHAVIOR_TABS;

export const behaviorTab = (tab: BehaviorTab) => `${BEHAVIOR_PAGE}?tab=${tab}`;
/** Opens one entry of the journal. */
export const journalEntryPage = (id: string) => `${BEHAVIOR_PAGE}?entry=${id}`;
export const reviewPage = (id: string) => `${BEHAVIOR_PAGE}/reviews/${id}`;

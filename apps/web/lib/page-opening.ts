/** The first page opens when the tab begins to load. */
let openedAt = 0;

/** Call it when the user goes to another page of the app. */
export const pageOpens = () => { openedAt = performance.now(); };

export const sincePageOpened = () => performance.now() - openedAt;

/** The same name written another way: case and extra spaces do not count. */
export const normalizeWords = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

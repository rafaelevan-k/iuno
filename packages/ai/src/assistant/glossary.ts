import { GLOSSARY as TERMS } from "@iuno/domain/glossary";

/** Something that a user may want to have explained, in the words of Iuno. */
export type GlossaryEntry = Readonly<{ term: string; aliases: readonly string[]; meaning: string }>;

/**
 * The only source for questions about terms, so that a model does not have to
 * know anything by itself. Whatever is missing here is answered with "belum ada
 * di daftar istilah". It is the same list as on the page /learn. The examples
 * stay out: a model could take their amounts for the user's own.
 */
export const GLOSSARY: readonly GlossaryEntry[] = TERMS.map(({ term, aliases, meaning }) => ({ term, aliases, meaning }));

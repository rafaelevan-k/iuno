/**
 * The provider that a consent for AI is given for. Every provider needs a
 * consent of its own. Take this from the API once it lists its providers (BE31);
 * the ID here has to be the one it uses.
 */
export const AI_PROVIDER = { id: "openai", name: "OpenAI" } as const;

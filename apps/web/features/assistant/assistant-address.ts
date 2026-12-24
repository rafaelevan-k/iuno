import { z } from "zod";

const ASSISTANT_PAGE = "/assistant";
export const conversationPage = (threadId: string) => `${ASSISTANT_PAGE}?thread=${threadId}`;
/** A new conversation about one instrument. */
export const askAboutPage = (instrumentId: string) => `${ASSISTANT_PAGE}?instrument=${instrumentId}`;

const uuid = z.uuid();
const readId = (value: string | null) => uuid.safeParse(value).data?.toLowerCase() ?? null;

/** Leaves out whatever it cannot read. */
export const readAssistantAddress = (address: { get(name: string): string | null }) => ({ threadId: readId(address.get("thread")), instrumentId: readId(address.get("instrument")) });

/** Shows a conversation that was just started, or an empty page for `null`. */
export function writeConversation({ searchParams }: URL, threadId: string | null) {
  searchParams.delete("instrument");
  if (threadId === null) searchParams.delete("thread");
  else searchParams.set("thread", threadId);
}

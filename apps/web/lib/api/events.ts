import type { z } from "zod";
import { API_BASE } from "./client";

/** In a row, without anything arriving in between. */
const MAX_INTERRUPTIONS = 3;

type Handlers<Event> = { onEvent: (event: Event) => void; onGiveUp: () => void };

/**
 * Passes on what happens to a piece of work, from its start until the caller stops it.
 * The browser connects again by itself and asks for what it missed. Calls `onGiveUp`
 * once when that does not work, so something else has to ask. Returns how to stop.
 */
export function followEvents<Event>(path: string, schema: z.ZodType<Event>, { onEvent, onGiveUp }: Handlers<Event>): () => void {
  if (typeof EventSource === "undefined") {
    onGiveUp();
    return () => undefined;
  }
  const source = new EventSource(`${API_BASE}${path}`);
  let interruptions = 0;
  const giveUp = () => { source.close(); onGiveUp(); };

  source.onmessage = ({ data }: MessageEvent<string>) => {
    const event = schema.safeParse(parseJson(data)).data;
    if (event === undefined) return giveUp();
    interruptions = 0;
    onEvent(event);
  };
  source.onerror = () => {
    interruptions += 1;
    // Closed means that the server refused; the browser does not try again then.
    if (source.readyState === EventSource.CLOSED || interruptions >= MAX_INTERRUPTIONS) giveUp();
  };
  return () => source.close();
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

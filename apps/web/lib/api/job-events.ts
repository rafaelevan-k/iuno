import { RecommendationJobEventSchema, type RecommendationJobEvent } from "@iuno/contracts";
import { API_BASE } from "./client";

/** In a row, without anything arriving in between. */
const MAX_INTERRUPTIONS = 3;

/**
 * Passes on what happens to a job, from its start until the caller stops it. The
 * browser connects again by itself and asks for what it missed. Calls `onGiveUp` once
 * when that does not work, so something else has to ask. Returns how to stop.
 */
export function followJobEvents(jobId: string, { onEvent, onGiveUp }: { onEvent: (event: RecommendationJobEvent) => void; onGiveUp: () => void }): () => void {
  if (typeof EventSource === "undefined") {
    onGiveUp();
    return () => undefined;
  }
  const source = new EventSource(`${API_BASE}/v1/recommendation-jobs/${jobId}/events`);
  let interruptions = 0;
  const giveUp = () => { source.close(); onGiveUp(); };

  source.onmessage = ({ data }: MessageEvent<string>) => {
    const event = RecommendationJobEventSchema.safeParse(parseJson(data)).data;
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

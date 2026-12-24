import type { AssistantEvent, RecommendationJobEvent } from "@iuno/contracts";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

/** What a browser does with an event stream; jsdom has none. A test plays the server. */
export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];

  readyState: number = FakeEventSource.OPEN;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) { FakeEventSource.opened.push(this); }
  close() { this.readyState = FakeEventSource.CLOSED; }

  send(...events: (AssistantEvent | RecommendationJobEvent)[]) { for (const event of events) this.sendText(JSON.stringify(event)); }
  sendText(data: string) { act(() => { if (this.readyState !== FakeEventSource.CLOSED) this.onmessage?.({ data }); }); }
  /** The connection dropped; the browser connects again by itself. */
  interrupt() { act(() => { this.readyState = FakeEventSource.CONNECTING; this.onerror?.(); }); }
  /** The server answered with an error, or that nothing is left. */
  refuse() { act(() => { this.readyState = FakeEventSource.CLOSED; this.onerror?.(); }); }
}

/** Every test gets a browser that can follow events. */
export function installFakeEventSource() {
  beforeEach(() => { FakeEventSource.opened = []; vi.stubGlobal("EventSource", FakeEventSource); });
  afterEach(() => { vi.unstubAllGlobals(); });
}

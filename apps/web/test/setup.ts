import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { handlers } from "./handlers";
import { server } from "./server";

vi.mock("next/navigation", () => import("./navigation"));

// The first page of a file can take longer than the default second on a busy CI runner.
configure({ asyncUtilTimeout: 5_000 });

// jsdom has no modal dialogs. This covers opening and closing only; Escape and
// the focus trap need a real browser.
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; };
// The checkbox measures itself; nothing has a size in jsdom.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
// Nothing scrolls in jsdom either.
Element.prototype.scrollIntoView ??= () => {};
// axe asks for a canvas to measure text, which jsdom does not draw.
HTMLCanvasElement.prototype.getContext = () => null;

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  server.resetHandlers(...handlers());
});
afterEach(cleanup);
afterAll(() => server.close());

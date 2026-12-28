import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { reportAnswer } from "@/lib/offline/connection";
import { handlers } from "./handlers";
import { server } from "./server";

vi.mock("next/navigation", () => import("./navigation"));

// The first page of a file can take longer than the default second on a busy CI runner.
configure({ asyncUtilTimeout: 5_000 });

// jsdom has no modal dialogs. This covers opening, closing, and returning the
// focus; Escape and the focus trap need a real browser.
const openedFrom = new WeakMap<HTMLDialogElement, Element | null>();
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
  openedFrom.set(this, document.activeElement);
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  const opener = openedFrom.get(this);
  if (opener instanceof HTMLElement) opener.focus();
};
// The checkbox measures itself; nothing has a size in jsdom.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
// A wide screen in a browser tab, unless a test says otherwise.
window.matchMedia ??= (media) => Object.assign(new EventTarget(), { media, matches: !media.includes("display-mode"), onchange: null, addListener() {}, removeListener() {} });
// The select asks which pointer it holds; jsdom has no pointer capture.
Element.prototype.hasPointerCapture ??= () => false;
// Nothing scrolls in jsdom either.
Element.prototype.scrollIntoView ??= () => {};
// axe asks for a canvas to measure text, which jsdom does not draw.
HTMLCanvasElement.prototype.getContext = () => null;

// A toast starts invisible to fade in. On a busy machine a test can find it before that.
beforeAll(() => {
  const style = document.createElement("style");
  style.textContent = "[data-sonner-toast][data-mounted=false] { opacity: 1 }";
  document.head.append(style);
});
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  server.resetHandlers(...handlers());
  reportAnswer();
});
// A toast removes itself 200 ms after it was closed, also when nothing shows it anymore.
// When the last test of a file is over sooner, that happens in a page that is gone, and fails the run.
const later = globalThis.setTimeout;
let hadToast = false;
afterEach(() => {
  hadToast ||= document.querySelector("[data-sonner-toast]") !== null;
  cleanup();
});
afterAll(async () => {
  if (hadToast) await new Promise((resolve) => later(resolve, 300));
  server.close();
});

import axe from "axe-core";
import { expect } from "vitest";

/** jsdom does not lay out or paint, so contrast needs a real browser. */
export async function expectNoAxeViolations(element: Element) {
  const { violations } = await axe.run(element, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" | ")}`)).toEqual([]);
}

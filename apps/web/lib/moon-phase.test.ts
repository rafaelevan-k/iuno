import { expect, it } from "vitest";
import { moonShareAt } from "./moon-phase";

it.each([
  ["a new moon", "2024-04-08T18:21:00Z", 0],
  ["a full moon", "2024-04-23T23:49:00Z", 1],
  ["a half moon", "2024-04-15T19:13:00Z", 0.5],
  ["a full moon before the one it counts from", "1999-12-22T17:31:00Z", 1],
])("knows %s", (_name, at, share) => {
  expect(Math.abs(moonShareAt(Date.parse(at)) - share)).toBeLessThan(0.08);
});

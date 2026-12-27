import { describe, expect, it } from "vitest";

import { DEFAULT_QUIET_HOURS, quietUntil } from "./quiet-hours.js";

/** A time in Jakarta on 21 December 2026. */
const at = (time: string) => new Date(`2026-12-21T${time}+07:00`);

describe("quiet hours", () => {
  it.each([
    ["21:59:59", null],
    ["22:00:00", "2026-12-22T07:00:00+07:00"],
    ["23:59:30", "2026-12-22T07:00:00+07:00"],
    ["00:00:00", "2026-12-21T07:00:00+07:00"],
    ["06:59:59", "2026-12-21T07:00:00+07:00"],
    ["07:00:00", null],
    ["12:00:00", null],
  ])("run past midnight: %s", (time, end) => {
    expect(quietUntil(at(time), DEFAULT_QUIET_HOURS)).toEqual(end === null ? null : new Date(end));
  });

  it.each([["12:59", null], ["13:00", "14:30"], ["14:29", "14:30"], ["14:30", null]])("can be within one day: %s", (time, end) => {
    expect(quietUntil(at(`${time}:00`), { start: "13:00", end: "14:30" })).toEqual(end === null ? null : at(`${end}:00`));
  });

  it("do not exist when they are turned off", () => {
    expect(quietUntil(at("23:00:00"), null)).toBeNull();
  });
});

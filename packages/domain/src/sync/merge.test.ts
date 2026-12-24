import { describe, expect, it } from "vitest";

import { mergeChange } from "./merge.js";

type Fields = { thesis: string; expectation: string | null; aiAllowed: boolean };
const base: Fields = { thesis: "Bunga turun", expectation: null, aiAllowed: false };

describe("merging a change from a device", () => {
  it("takes each field from the side that changed it", () => {
    expect(mergeChange({ base, device: { ...base, thesis: "Bunga naik" }, server: { ...base, expectation: "Naik 5%" } }))
      .toEqual({ merged: { thesis: "Bunga naik", expectation: "Naik 5%", aiAllowed: false }, disputed: [] });
  });

  it("leaves a field alone that nobody changed, and one that both changed alike", () => {
    expect(mergeChange({ base, device: base, server: base })).toEqual({ merged: base, disputed: [] });
    const same = { ...base, thesis: "Bunga naik" };
    expect(mergeChange({ base, device: same, server: same })).toEqual({ merged: same, disputed: [] });
  });

  it("names every field that both changed differently and keeps the one of the server", () => {
    expect(mergeChange({
      base,
      device: { thesis: "Versi perangkat", expectation: "Turun", aiAllowed: true },
      server: { thesis: "Versi server", expectation: "Naik", aiAllowed: false },
    })).toEqual({ merged: { thesis: "Versi server", expectation: "Naik", aiAllowed: true }, disputed: ["thesis", "expectation"] });
  });

  it("counts emptying a field as a change", () => {
    const filled: Fields = { ...base, expectation: "Naik" };
    expect(mergeChange({ base: filled, device: { ...filled, expectation: null }, server: filled }).merged.expectation).toBeNull();
    expect(mergeChange({ base: filled, device: { ...filled, expectation: null }, server: { ...filled, expectation: "Turun" } }).disputed).toEqual(["expectation"]);
  });

  it("changes nothing of what it was given", () => {
    const server = { ...base };
    mergeChange({ base, device: { ...base, thesis: "Bunga naik" }, server });
    expect(server).toEqual(base);
  });
});

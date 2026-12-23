import { ELIGIBILITY_REASONS, type EligibilityCode } from "@iuno/domain/eligibility";
import { describe, expect, it } from "vitest";

import { describeRejection } from "./labels.js";

const VALUES: Record<(typeof ELIGIBILITY_REASONS)[EligibilityCode], [string, string]> = {
  text: ["suspended", "active"],
  money: ["1523.45", "2000000"],
  days: ["9", "5"],
  date: ["2026-12-24", "2027-01-31"],
  level: ["5", "3"],
  score: ["20", "50"],
  months: ["6", "36"],
  percent: ["88.24", "80"],
};

describe("describeRejection", () => {
  it.each(Object.entries(ELIGIBILITY_REASONS) as [EligibilityCode, keyof typeof VALUES][])("puts %s into one plain sentence", (code, kind) => {
    const [actual, limit] = VALUES[kind];
    const text = describeRejection({ code, actual, limit });
    expect(text).toMatch(/^[A-Z].*\.$/u);
    expect(text).not.toMatch(/undefined|null|NaN|Invalid|_/u);
  });

  it("writes values the way people read them", () => {
    expect(describeRejection({ code: "metadata_incomplete", actual: "minimumOrder,fees,benchmark", limit: null })).toBe("Data produknya kurang: minimum pembelian, biaya, dan tolok ukur.");
    expect(describeRejection({ code: "price_from_future", actual: "2026-12-24T20:00:00.000Z", limit: "2026-12-24T03:00:00.000Z" })).toBe("Tanggal harganya 25 Desember 2026, setelah waktu pemeriksaan.");
    expect(describeRejection({ code: "issuer_exposure", actual: "88.24", limit: "10" })).toBe("Porsi penerbitnya akan menjadi 88,24%, di atas batasmu 10%.");
    expect(describeRejection({ code: "below_minimum_purchase", actual: "1523.45", limit: "2000000" })).toBe("Uang yang bisa dipakai Rp1.523,45, sedangkan pembelian terkecilnya Rp2.000.000 termasuk biaya.");
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  CONSENT_DOCUMENT_VERSIONS,
  consentStatusOf,
  DEFAULT_SETTINGS,
  findMissingProfileFields,
  isAiProcessingAllowed,
  isOnboardingStepOpen,
  LEGAL_DOCUMENT_VERSIONS,
  missingPrerequisite,
  ONBOARDING_STEPS,
  resumeOnboardingAt,
  withdrawnTogether,
  type ConsentRecord,
  type ConsentType,
  type ProfileState,
} from "./index.js";

const readDocument = (path: string) =>
  readFileSync(new URL(`../../../../docs/${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");

const consent = (type: ConsentType, change: Partial<ConsentRecord> = {}): ConsentRecord => ({
  type,
  provider: type.startsWith("ai_") ? "alpha" : null,
  granted: true,
  documentVersion: CONSENT_DOCUMENT_VERSIONS[type],
  ...change,
});

describe("legal documents", () => {
  // Someone agreed to exactly this text. To change it, add a file with the
  // next version, raise LEGAL_DOCUMENT_VERSIONS, and add its hash here.
  it.each([
    ["privacy_notice", "1", "privacy-notice-v1.md", "b5c50008618b33544665274ba9a0946eb1d27a6bf8d17c20f116d974d1d69422"],
    ["privacy_notice", "2", "privacy-notice-v2.md", "d331380593b438aab569232e72a9e540e8fcba94099db33daa957ce65936961c"],
    ["privacy_notice", "3", "privacy-notice-v3.md", "489fdb5a309bb9b5155e5814990e63b223e220abbf950eda996fb0052ab037a5"],
    ["privacy_notice", "4", "privacy-notice-v4.md", "d3e1ee3d37191fa2a9dfd250e5c389b8ff89fb491b2e3a3281491af44eeeef4e"],
    ["privacy_notice", "5", "privacy-notice-v5.md", "1fb069f06a47631d907bf5e94c1531607fd7ba3d9a3d90d4225e5778909f81b8"],
    ["privacy_notice", "6", "privacy-notice-v6.md", "00a4d2f3ee2cc3ce2bfe33b45009f6ea5a1177ef635679ddb46e5027c0077fd1"],
    ["privacy_notice", "7", "privacy-notice-v7.md", "88a4a39921828a8b70eb3c678d44349552c1cdf0f3d3a087657a72509ae845f2"],
    ["privacy_notice", "8", "privacy-notice-v8.md", "0eaf951bd6d3486d1aeb3fdc195ce0d972ebee7f45fcfbce76541c93cf321840"],
    ["disclaimer", "1", "disclaimer-v1.md", "88d74301590ed899a9802b1667e9f380be11835059f722345f2bfafd6ce7e6e6"],
  ])("keeps the text of %s version %s", (_type, version, file, hash) => {
    const text = readDocument(`legal/${file}`);
    expect(createHash("sha256").update(text).digest("hex")).toBe(hash);
    expect(text).toContain(`\nVersi: ${version}\n`);
    expect(text).toContain("Belum ditinjau ahli hukum");
  });

  it("has a file for every version that applies", () => {
    for (const [type, version] of Object.entries(LEGAL_DOCUMENT_VERSIONS)) {
      expect(readDocument(`legal/${type.replaceAll("_", "-")}-v${version}.md`)).toContain(`\nVersi: ${version}\n`);
    }
  });
});

describe("consents", () => {
  const all = [consent("privacy_notice"), consent("ai_processing"), consent("ai_journal_processing")];
  const analysis = { provider: "alpha", includesJournal: false };

  it("only counts a granted consent to the current text", () => {
    expect(consentStatusOf(undefined)).toBe("not_given");
    expect(consentStatusOf(consent("disclaimer"))).toBe("granted");
    expect(consentStatusOf(consent("disclaimer", { documentVersion: "0" }))).toBe("outdated");
    expect(consentStatusOf(consent("disclaimer", { granted: false }))).toBe("withdrawn");
  });

  it("blocks AI by default and allows only what was agreed to", () => {
    expect(isAiProcessingAllowed([], analysis)).toBe(false);
    expect(isAiProcessingAllowed(all.slice(0, 2), analysis)).toBe(true);
    expect(isAiProcessingAllowed(all.slice(0, 2), { ...analysis, includesJournal: true })).toBe(false);
    expect(isAiProcessingAllowed(all, { ...analysis, includesJournal: true })).toBe(true);
  });

  it.each<[string, ConsentRecord[]]>([
    ["another provider was approved", [all[0]!, consent("ai_processing", { provider: "beta" })]],
    ["it was withdrawn", [all[0]!, consent("ai_processing", { granted: false })]],
    ["the text changed", [all[0]!, consent("ai_processing", { documentVersion: "0" })]],
    ["the privacy notice was withdrawn", [consent("privacy_notice", { granted: false }), all[1]!]],
    ["the privacy notice was never accepted", [all[1]!]],
  ])("blocks AI when %s", (_reason, records) => {
    expect(isAiProcessingAllowed(records, analysis)).toBe(false);
  });

  it("asks for the consent that another one builds on", () => {
    expect(missingPrerequisite([], "disclaimer", null)).toBeUndefined();
    expect(missingPrerequisite([], "ai_processing", "alpha")).toBe("privacy_notice");
    expect(missingPrerequisite(all.slice(0, 2), "ai_journal_processing", "alpha")).toBeUndefined();
    expect(missingPrerequisite(all.slice(0, 2), "ai_journal_processing", "beta")).toBe("ai_processing");
  });

  it("ends everything that builds on a withdrawn consent, for the same provider", () => {
    const beta = consent("ai_processing", { provider: "beta" });
    const records = [...all, beta, consent("disclaimer")];
    expect(withdrawnTogether(records, "ai_journal_processing", "alpha")).toEqual([all[2]]);
    expect(withdrawnTogether(records, "ai_processing", "alpha")).toEqual([all[1], all[2]]);
    expect(withdrawnTogether(records, "privacy_notice", null)).toEqual([...all, beta]);
    expect(withdrawnTogether(records, "disclaimer", null)).toEqual([consent("disclaimer")]);
  });

  it("withdraws nothing twice, but still what was left over", () => {
    const withdrawn = consent("ai_processing", { granted: false });
    expect(withdrawnTogether([withdrawn], "ai_processing", "alpha")).toEqual([]);
    expect(withdrawnTogether([withdrawn, all[2]!], "ai_processing", "alpha")).toEqual([all[2]]);
  });
});

describe("onboarding", () => {
  const complete: ProfileState = {
    privacy_notice: true, disclaimer: true, financial_baseline: true, risk_assessment: true, active_goal: true,
  };
  const missingWithout = (...fields: (keyof ProfileState)[]) =>
    findMissingProfileFields({ ...complete, ...Object.fromEntries(fields.map((field) => [field, false])) });

  it("names every missing field in the order of the steps", () => {
    expect(findMissingProfileFields(complete)).toEqual([]);
    expect(missingWithout("active_goal", "disclaimer")).toEqual([
      { field: "disclaimer", step: "consent" }, { field: "active_goal", step: "goals" },
    ]);
  });

  it("opens the steps one after another", () => {
    const openSteps = (...fields: (keyof ProfileState)[]) =>
      ONBOARDING_STEPS.filter((step) => isOnboardingStepOpen(step, missingWithout(...fields)));
    expect(openSteps("disclaimer", "risk_assessment")).toEqual(["consent"]);
    expect(openSteps("risk_assessment", "active_goal")).toEqual(["consent", "baseline", "risk_profile"]);
    expect(openSteps()).toEqual([...ONBOARDING_STEPS]);
  });

  it("continues at the last step, or earlier when something is no longer done", () => {
    expect(resumeOnboardingAt(undefined, missingWithout("privacy_notice"))).toBe("consent");
    expect(resumeOnboardingAt("goals", missingWithout("active_goal"))).toBe("goals");
    expect(resumeOnboardingAt("baseline", [])).toBe("baseline");
    expect(resumeOnboardingAt("portfolio", missingWithout("disclaimer", "active_goal"))).toBe("consent");
  });
});

describe("DEFAULT_SETTINGS", () => {
  it("is documented exactly as it is applied", () => {
    const document = readDocument("settings.md");
    for (const [assetClass, share] of Object.entries(DEFAULT_SETTINGS.maxAssetClassExposure)) {
      expect(document).toContain(`| \`${assetClass}\` | ${share}% |`);
    }
    for (const [data, days] of Object.entries(DEFAULT_SETTINGS.retentionDays)) {
      expect(document).toContain(`| \`${data}\` | ${days} hari |`);
    }
    for (const [signal, isOn] of Object.entries(DEFAULT_SETTINGS.behaviorSignals)) {
      expect(isOn && document.includes(`\`${signal}\``)).toBe(true);
    }
    expect(document).toContain(`Bawaan: ${DEFAULT_SETTINGS.maxIssuerExposure}%.`);
    expect(document).toContain(`Bawaan: Rp${DEFAULT_SETTINGS.cashBuffer}.`);
    expect(document).toContain(`Bawaan: Rp${Number(DEFAULT_SETTINGS.monthlyAiBudget).toLocaleString("id-ID")} `);
  });
});

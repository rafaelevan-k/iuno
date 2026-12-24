/**
 * Version of the text in `docs/legal` that applies now. A changed text gets a
 * new version and file; consent to an older version then no longer counts.
 */
export const LEGAL_DOCUMENT_VERSIONS = { privacy_notice: "3", disclaimer: "1" } as const;

/** The AI consents are given on the terms of the privacy notice. */
export const CONSENT_DOCUMENT_VERSIONS = {
  privacy_notice: LEGAL_DOCUMENT_VERSIONS.privacy_notice,
  disclaimer: LEGAL_DOCUMENT_VERSIONS.disclaimer,
  ai_processing: LEGAL_DOCUMENT_VERSIONS.privacy_notice,
  ai_journal_processing: LEGAL_DOCUMENT_VERSIONS.privacy_notice,
} as const;

export type ConsentType = keyof typeof CONSENT_DOCUMENT_VERSIONS;

/** Each AI provider receives the data separately, so each needs its own consent. */
export const isAiConsent = (type: ConsentType) => type === "ai_processing" || type === "ai_journal_processing";

/** A consent only makes sense together with the one it builds on. */
const PREREQUISITES: Partial<Record<ConsentType, ConsentType>> = {
  ai_processing: "privacy_notice",
  ai_journal_processing: "ai_processing",
};

/** The latest entry for one type and provider. */
export type ConsentRecord = {
  type: ConsentType;
  /** Set for AI consents only. */
  provider: string | null;
  granted: boolean;
  documentVersion: string;
};

export type ConsentStatus = "not_given" | "granted" | "outdated" | "withdrawn";

export function consentStatusOf(record: ConsentRecord | undefined): ConsentStatus {
  if (record === undefined) return "not_given";
  if (!record.granted) return "withdrawn";
  return record.documentVersion === CONSENT_DOCUMENT_VERSIONS[record.type] ? "granted" : "outdated";
}

export function findConsent<Entry extends ConsentRecord>(
  records: readonly Entry[],
  type: ConsentType,
  provider: string | null,
): Entry | undefined {
  return records.find((record) => record.type === type && record.provider === (isAiConsent(type) ? provider : null));
}

/** The consent that has to be granted first, when it is not. */
export function missingPrerequisite(
  records: readonly ConsentRecord[],
  type: ConsentType,
  provider: string | null,
): ConsentType | undefined {
  const needed = PREREQUISITES[type];
  return needed === undefined || consentStatusOf(findConsent(records, needed, provider)) === "granted" ? undefined : needed;
}

/**
 * Everything that ends when this consent is withdrawn. Without this, giving
 * the first one again would silently bring the others back.
 */
export function withdrawnTogether<Entry extends ConsentRecord>(
  records: readonly Entry[],
  type: ConsentType,
  provider: string | null,
): Entry[] {
  const ends = (record: ConsentRecord): boolean => {
    if (record.type === type) return record.provider === (isAiConsent(type) ? provider : null);
    const needed = PREREQUISITES[record.type];
    const base = needed && findConsent(records, needed, record.provider);
    return base !== undefined && ends(base);
  };
  return records.filter((record) => record.granted && ends(record));
}

/** Must be checked right before every call to a model, with fresh records. */
export function isAiProcessingAllowed(
  records: readonly ConsentRecord[],
  use: { provider: string; includesJournal: boolean },
): boolean {
  const needed: ConsentType[] = ["privacy_notice", "ai_processing"];
  if (use.includesJournal) needed.push("ai_journal_processing");
  return needed.every((type) => consentStatusOf(findConsent(records, type, use.provider)) === "granted");
}

import { PROBLEM_CODES, type AiRecipient, type Consent, type ConsentList, type RecordConsent } from "@iuno/contracts";
import type { ConsentRepository, ConsentRow } from "@iuno/db";
import {
  CONSENT_DOCUMENT_VERSIONS,
  consentStatusOf,
  findConsent,
  isAiConsent,
  isAiProcessingAllowed,
  missingPrerequisite,
  withdrawnTogether,
  type ConsentType,
} from "@iuno/domain/profile";

import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";

const CONSENT_NAMES: Record<ConsentType, string> = {
  privacy_notice: "pemberitahuan privasi",
  disclaimer: "batasan Iuno",
  ai_processing: "pemrosesan oleh AI dengan penyedia ini",
  ai_journal_processing: "pemrosesan jurnal oleh AI dengan penyedia ini",
};

type LatestConsent = ConsentRow & { type: ConsentType };

export async function listLatestConsents(consents: ConsentRepository): Promise<LatestConsent[]> {
  // A check constraint limits the column to these types.
  return await consents.listLatest() as LatestConsent[];
}

function toConsent(type: ConsentType, provider: string | null, latest: LatestConsent | undefined): Consent {
  return {
    type,
    provider,
    status: consentStatusOf(latest),
    documentVersion: latest?.documentVersion ?? null,
    recordedAt: latest?.recordedAt.toISOString() ?? null,
  };
}

function toConsentList(latest: LatestConsent[], aiProvider: AiRecipient): ConsentList {
  return {
    documentVersions: CONSENT_DOCUMENT_VERSIONS,
    aiProvider,
    items: [
      ...(["privacy_notice", "disclaimer"] as const).map((type) => toConsent(type, null, findConsent(latest, type, null))),
      ...latest.filter(({ type }) => isAiConsent(type)).map((consent) => toConsent(consent.type, consent.provider, consent)),
    ],
  };
}

export class ConsentService {
  constructor(
    private readonly consents: ConsentRepository,
    /** Who gets the data now. That changes with the model that the user chooses. */
    private readonly findAiProvider: () => Promise<AiRecipient>,
  ) {}

  async list(): Promise<ConsentList> {
    return toConsentList(await listLatestConsents(this.consents), await this.findAiProvider());
  }

  /** Records what changes; saying the same thing again changes nothing. */
  async record(input: RecordConsent, context: MutationContext): Promise<ConsentList> {
    const { type } = input;
    const provider = input.provider ?? null;
    const aiProvider = await this.findAiProvider();
    return this.consents.withAppendTransaction(context, async (consents) => {
      const latest = await listLatestConsents(consents);
      if (input.granted) {
        assertGrantable(latest, input);
        if (consentStatusOf(findConsent(latest, type, provider)) !== "granted") {
          await consents.append([{ type, provider, granted: true, documentVersion: input.documentVersion }]);
        }
      } else {
        await consents.append(withdrawnTogether(latest, type, provider).map((consent) => ({
          type: consent.type,
          provider: consent.provider,
          granted: false,
          // The text that is no longer agreed to, which can be an older one.
          documentVersion: consent.documentVersion,
        })));
      }
      return toConsentList(await listLatestConsents(consents), aiProvider);
    });
  }

  /** Call right before data goes to a model. Reads the consents every time. */
  async assertAiProcessingAllowed(use: { provider: string; includesJournal: boolean }): Promise<void> {
    if (!isAiProcessingAllowed(await listLatestConsents(this.consents), use)) {
      throw new ApiError(PROBLEM_CODES.consentRequired, "Analisis ini membutuhkan persetujuan pemrosesan oleh AI.");
    }
  }
}

function assertGrantable(latest: LatestConsent[], input: Extract<RecordConsent, { granted: true }>) {
  const { type, documentVersion } = input;
  if (documentVersion !== CONSENT_DOCUMENT_VERSIONS[type]) {
    const message = "Teks yang kamu setujui sudah diperbarui. Muat ulang dan baca versi terbarunya.";
    throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", "documentVersion"], code: "custom", message }]);
  }
  const needed = missingPrerequisite(latest, type, input.provider ?? null);
  if (needed !== undefined) {
    const message = `Setujui ${CONSENT_NAMES[needed]} lebih dulu.`;
    throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", "type"], code: "custom", message }]);
  }
}

export type ConsentOperations = Pick<ConsentService, "list" | "record" | "assertAiProcessingAllowed">;

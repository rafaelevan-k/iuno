import {
  BehaviorEvidenceSchema,
  PROBLEM_CODES,
  type AssetClass,
  type BehaviorEvidence,
  type BehaviorSignal,
  type BehaviorSignalPage,
  type BehaviorSignalQuery,
  type BehaviorSignalReceipt,
  type BehaviorSignalStatus,
  type BehaviorSignalType,
  type CorrectBehaviorSignal,
  type RecommendedInstrument,
} from "@iuno/contracts";
import type { BehaviorSignalPosition, BehaviorSignalRepository, BehaviorSignalRow, InstrumentRepository, UserSettingsRepository } from "@iuno/db";
import { confidenceLevelOf, judgeEvidence, leaveOut, type BehaviorEvidence as FoundEvidence, type SiftedObservations } from "@iuno/domain/behavior";
import { z } from "zod";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { readSettings } from "../profile/settings.js";
import { toFindingRow } from "./detection.js";
import { SIGNAL_TEXTS } from "./texts.js";

type Change = Pick<MutationContext, "traceId" | "ifMatch">;
type Sources = {
  signals: BehaviorSignalRepository;
  settings: Pick<UserSettingsRepository, "get">;
  instruments: Pick<InstrumentRepository, "getMany">;
};

const PositionSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);

function readCursor(cursor: string): BehaviorSignalPosition {
  const position = PositionSchema.safeParse(decodeCursor(cursor));
  if (!position.success) throw new ApiError(PROBLEM_CODES.invalidCursor);
  const [detectedAt, id] = position.data;
  return { detectedAt: new Date(detectedAt), id };
}

const typeOf = ({ signalType }: BehaviorSignalRow) => signalType as BehaviorSignalType;
const isOpen = ({ status, endedAt }: Pick<BehaviorSignalRow, "status" | "endedAt">) => status !== "dismissed" && endedAt === null;
/** Only detection writes these, in the shape of the domain. */
const evidenceIn = (stored: BehaviorSignalRow["evidenceReferences"]) => stored as unknown as FoundEvidence[];
const siftedOf = ({ evidenceReferences, leftOutEvidence, considered }: BehaviorSignalRow): SiftedObservations =>
  ({ evidence: evidenceIn(evidenceReferences), leftOut: evidenceIn(leftOutEvidence), considered });
const instrumentIdOf = (evidence: FoundEvidence) => "instrumentId" in evidence ? evidence.instrumentId : undefined;
const invalid = (field: keyof CorrectBehaviorSignal, message: string) => new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);

function toEvidence(item: FoundEvidence, counts: boolean, instruments: ReadonlyMap<string, RecommendedInstrument>): BehaviorEvidence {
  if (!("instrumentId" in item)) return BehaviorEvidenceSchema.parse({ ...item, counts });
  const { instrumentId, ...evidence } = item;
  return BehaviorEvidenceSchema.parse({ ...evidence, counts, instrument: instruments.get(instrumentId) });
}

/** What the user can see of the patterns in their decisions, and say about them. */
export class BehaviorService {
  constructor(private readonly sources: Sources) {}

  async list({ status, cursor, limit }: BehaviorSignalQuery): Promise<BehaviorSignalPage> {
    const { behaviorSignals: isOn } = await readSettings(this.sources.settings);
    const current = status === "current" ? { isOpen: true as const, types: Object.entries(isOn).flatMap(([type, on]) => on ? [type] : []) } : {};
    // One more than asked for tells whether another page follows.
    const rows = await this.sources.signals.list({ ...current, after: cursor === undefined ? undefined : readCursor(cursor), limit: limit + 1 });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: await this.describe(shown, isOn),
      pageInfo: { nextCursor: last === undefined ? null : encodeCursor([last.detectedAt.toISOString(), last.id]), hasNextPage: last !== undefined },
    };
  }

  async get(id: string): Promise<BehaviorSignal> {
    const { behaviorSignals: isOn } = await readSettings(this.sources.settings);
    const [signal] = await this.describe([await this.find(this.sources.signals, id)], isOn);
    return signal!;
  }

  async confirm(id: string, context: Change): Promise<BehaviorSignalReceipt> {
    return this.answer(id, context, async (signals, row) => {
      // One that is over stays over, so it is in nobody's way.
      if (row.endedAt === null) await this.assertNoNewer(signals, row);
      return signals.answer(row.id, { status: "confirmed", correction: row.correction });
    });
  }

  async dismiss(id: string, context: Change): Promise<BehaviorSignalReceipt> {
    return this.answer(id, context, (signals, row) => signals.answer(row.id, { status: "dismissed", correction: row.correction }));
  }

  /** Judges the signal again on what is left. Too little ends it, and enough brings back one that a correction had ended. */
  async correct(id: string, { excludedEvidence, note }: CorrectBehaviorSignal, context: Change): Promise<BehaviorSignalReceipt> {
    return this.answer(id, context, async (signals, row) => {
      const found = siftedOf(row);
      const known = new Set([...found.evidence, ...found.leftOut].map(({ key }) => key));
      if (excludedEvidence.some((key) => !known.has(key))) throw invalid("excludedEvidence", "Sebagian bukti ini tidak ada di sinyalnya. Muat ulang lalu coba lagi.");
      const left = leaveOut(found, new Set(excludedEvidence));
      const confidence = judgeEvidence(typeOf(row), left);
      if (confidence !== null) await this.assertNoNewer(signals, row);
      const { evidenceReferences, considered } = toFindingRow({ ...left, confidence: confidence ?? 0 });
      return signals.answer(row.id, {
        status: excludedEvidence.length === 0 && note === null ? "active" : "corrected",
        correction: note,
        evidenceReferences,
        leftOutEvidence: left.leftOut.map((item) => ({ ...item })),
        considered,
        ...(confidence === null ? {} : { confidence: String(confidence) }),
        endedAt: confidence === null ? row.endedAt ?? new Date() : null,
      });
    });
  }

  async remove(id: string, { traceId, ifMatch }: Change): Promise<void> {
    await this.sources.signals.withBehaviorTransaction({ traceId }, async (signals) => {
      const row = await this.find(signals, id);
      assertIfMatch(ifMatch, row);
      await signals.delete(row);
    });
  }

  private async answer(id: string, { traceId, ifMatch }: Change, change: (signals: BehaviorSignalRepository, row: BehaviorSignalRow) => Promise<BehaviorSignalRow>): Promise<BehaviorSignalReceipt> {
    const { behaviorSignals: isOn } = await readSettings(this.sources.settings);
    return this.sources.signals.withBehaviorTransaction({ traceId }, async (signals) => {
      const row = await this.find(signals, id);
      assertIfMatch(ifMatch, row);
      const changed = await change(signals, row);
      return { id: changed.id, version: changed.version, status: changed.status as BehaviorSignalStatus, isInForce: isOpen(changed) && isOn[typeOf(changed)] };
    });
  }

  private async find(signals: Pick<BehaviorSignalRepository, "get">, id: string): Promise<BehaviorSignalRow> {
    const row = await signals.get(id);
    if (row === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Sinyal tidak ditemukan.");
    return row;
  }

  /** Two signals of one kind never count at the same time. */
  private async assertNoNewer(signals: BehaviorSignalRepository, row: BehaviorSignalRow) {
    if ((await signals.listOpen()).some(({ id, signalType }) => id !== row.id && signalType === row.signalType)) {
      throw new ApiError(PROBLEM_CODES.signalConflict, "Sudah ada sinyal yang lebih baru untuk pola ini. Muat ulang untuk melihatnya.");
    }
  }

  private async describe(rows: readonly BehaviorSignalRow[], isOn: Readonly<Record<BehaviorSignalType, boolean>>): Promise<BehaviorSignal[]> {
    const ids = rows.flatMap((row) => { const { evidence, leftOut } = siftedOf(row); return [...evidence, ...leftOut].flatMap((item) => instrumentIdOf(item) ?? []); });
    const instruments = new Map((await this.sources.instruments.getMany([...new Set(ids)])).map(({ id, assetClass, symbol, name }): [string, RecommendedInstrument] => [id, { id, assetClass: assetClass as AssetClass, symbol, name }]));
    return rows.map((row) => {
      const found = siftedOf(row);
      const { summary, suggestion, effect } = SIGNAL_TEXTS[typeOf(row)];
      const isInForce = isOpen(row) && isOn[typeOf(row)];
      return {
        id: row.id,
        version: row.version,
        type: typeOf(row),
        summary: summary(found),
        suggestion,
        effect: isInForce ? effect : null,
        confidence: confidenceLevelOf(Number(row.confidence)),
        status: row.status as BehaviorSignalStatus,
        note: row.correction,
        isInForce,
        evidence: [...found.evidence.map((item) => toEvidence(item, true, instruments)), ...found.leftOut.map((item) => toEvidence(item, false, instruments))],
        detectedAt: row.detectedAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }
}

export type BehaviorOperations = Pick<BehaviorService, "list" | "get" | "confirm" | "correct" | "dismiss" | "remove">;

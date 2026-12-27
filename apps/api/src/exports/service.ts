import { PROBLEM_CODES, type CurrentDataExport, type DataExport } from "@iuno/contracts";
import type { DataExportRepository, DataExportRow } from "@iuno/db";

import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf } from "../jakarta-time.js";
import type { JobQueue } from "../jobs/jobs.js";
import type { ExportCipher } from "./cipher.js";

export const CREATE_DATA_EXPORT = "create_data_export";

export type ExportDownload = { fileName: string; sizeBytes: number; content: AsyncIterable<Buffer> };

/** `sessionId` is the session that asks: an export is only there for the one that it was made for. */
export class DataExportService {
  constructor(
    private readonly exports: DataExportRepository,
    private readonly cipher: ExportCipher | undefined,
    private readonly jobs: JobQueue | undefined,
  ) {}

  async request(sessionId: string, context: Pick<MutationContext, "traceId">): Promise<DataExport> {
    if (this.cipher === undefined || this.jobs === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable, "Ekspor data belum disiapkan di server.");
    const row = await this.exports.request(sessionId, context);
    // Also for one that was there already, in case it was stored but never started.
    await this.jobs.enqueue({ type: CREATE_DATA_EXPORT, payload: { exportId: row.id }, dedupeKey: row.id, userId: this.exports.ownerUserId });
    return this.toDataExport(await this.exports.find(row.id) ?? row);
  }

  async current(sessionId: string): Promise<CurrentDataExport> {
    const row = await this.exports.findOfSession(sessionId);
    return { export: row === undefined ? null : this.toDataExport(row) };
  }

  /** Decrypts piece by piece, so the whole file is never in memory. */
  async download(id: string, sessionId: string): Promise<ExportDownload> {
    const [{ cipher, exports }, row] = [this, await this.exports.findOfSession(sessionId)];
    if (row?.id !== id) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Ekspor ini tidak ditemukan. File ekspor hanya bisa diunduh dari sesi yang memintanya.");
    const { sizeBytes, partCount, keyVersion } = row;
    if (cipher === undefined || sizeBytes === null || partCount === null || keyVersion === null || this.statusOf(row) !== "ready") {
      throw new ApiError(PROBLEM_CODES.resourceNotFound, "File ekspor ini belum siap atau sudah tidak ada. Buat ekspor baru kalau perlu.");
    }
    const open = async (number: number) => {
      const sealed = await exports.readPart(id, number);
      if (sealed === undefined) throw new Error("A part of an export is missing");
      return cipher.open({ userId: exports.ownerUserId, exportId: id, number }, sealed, keyVersion);
    };
    // Before anything is sent, so that a problem can still be told.
    const first = await open(0);
    return {
      fileName: `iuno-ekspor-${jakartaDateOf(row.requestedAt)}.zip`,
      sizeBytes,
      content: (async function* () {
        yield first;
        for (let number = 1; number < partCount; number += 1) yield await open(number);
      })(),
    };
  }

  private statusOf({ status, expiresAt, keyVersion }: DataExportRow): DataExport["status"] {
    if (status !== "ready") return status as "queued" | "failed";
    // Without its key it can no longer be opened either.
    return expiresAt.getTime() > Date.now() && keyVersion !== null && this.cipher?.has(keyVersion) ? "ready" : "expired";
  }

  private toDataExport(row: DataExportRow): DataExport {
    const status = this.statusOf(row);
    return {
      id: row.id,
      status,
      requestedAt: row.requestedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      expiresAt: status === "ready" ? row.expiresAt.toISOString() : null,
      sizeBytes: row.sizeBytes,
    };
  }
}

export type DataExportOperations = Pick<DataExportService, "request" | "current" | "download">;

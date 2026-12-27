import { z } from "zod";

export const DataExportStatusSchema = z.enum([
  "queued",
  "ready",
  "failed",
  /** The file is gone; another one has to be asked for. */
  "expired",
]);
export type DataExportStatus = z.infer<typeof DataExportStatusSchema>;

export const DataExportSchema = z.strictObject({
  id: z.uuid(),
  status: DataExportStatusSchema,
  requestedAt: z.iso.datetime({ offset: true }),
  completedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Until when the file can be fetched. Null unless it is ready. */
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  sizeBytes: z.number().int().positive().nullable(),
});
export type DataExport = z.infer<typeof DataExportSchema>;

/** The last one that this session asked for. Another session, of the same user too, does not see it. */
export const CurrentDataExportSchema = z.strictObject({ export: DataExportSchema.nullable() });
export type CurrentDataExport = z.infer<typeof CurrentDataExportSchema>;

export const DataExportParamsSchema = z.strictObject({ exportId: z.uuid() });

/** Rises when something in the file changes its name or its meaning; what is only added does not count. */
export const DATA_EXPORT_VERSION = 1;

/** The JSON file in an export. Amounts are decimal strings and moments are in UTC. */
export const DataExportFileSchema = z.strictObject({
  format: z.literal("iuno-export"),
  schemaVersion: z.literal(DATA_EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  /** The rows of each kind of data, by the name of its table. */
  data: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});
export type DataExportFile = z.infer<typeof DataExportFileSchema>;

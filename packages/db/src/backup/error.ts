const MESSAGES = {
  not_a_backup: "This file is not a backup of Iuno",
  damaged_or_other_key: "The backup was damaged, or made with another key",
  not_migrated: "This database has no migrations of Iuno",
  not_empty: "The database already has tables, and nothing is overwritten",
  unknown_version: "This version of Iuno does not know the migrations of the backup",
  other_tables: "The tables of the backup are not those of its migrations",
  not_identical: "What was restored is not what was backed up",
} as const;

export class BackupError extends Error {
  /** `subject` is the name of a table, never something from a row. */
  constructor(readonly code: keyof typeof MESSAGES, readonly subject?: string) {
    super(subject === undefined ? MESSAGES[code] : `${MESSAGES[code]}: ${subject}`);
    this.name = "BackupError";
  }
}

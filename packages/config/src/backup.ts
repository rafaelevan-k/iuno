const KEY_BYTES = 32;

/** The key of the backups; undefined without one. Not a part of what the API reads: the server has no use for it. */
export function readBackupKey(environment: NodeJS.ProcessEnv = process.env): Buffer | undefined {
  const value = environment.BACKUP_ENCRYPTION_KEY;
  if (!value) return undefined;
  const key = Buffer.from(value, "base64url");
  // The message must not repeat what it is about.
  if (!/^[A-Za-z0-9_-]{43}$/.test(value) || key.length !== KEY_BYTES) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 bytes in base64url");
  return key;
}

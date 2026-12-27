import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";

import { createDatabaseClient, type IunoDatabase } from "./client.js";

const ROLES = { api: "iuno_api", worker: "iuno_worker" } as const;
type LoginName = keyof typeof ROLES;

/** What PostgreSQL stores of a password. Sent instead of the password, so that never ends up in a log of the database. */
export function scramVerifier(password: string, salt = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const hmac = (text: string) => createHmac("sha256", salted).update(text).digest();
  const storedKey = createHash("sha256").update(hmac("Client Key")).digest("base64");
  return ["SCRAM-SHA-256", `${iterations}:${salt.toString("base64")}`, `${storedKey}:${hmac("Server Key").toString("base64")}`].join("$");
}

/** The same address for another user. The pooler of Supabase wants the project behind the name, as in `postgres.project`. */
export function addressFor(databaseUrl: string, role: string, password: string): string {
  const url = new URL(databaseUrl);
  const project = decodeURIComponent(url.username).split(".").slice(1).join(".");
  url.username = project === "" ? role : `${role}.${project}`;
  url.password = password;
  return url.href;
}

const codeOf = (error: unknown) => {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  return typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code) : "UNKNOWN";
};

/** Tries out what a login has to be able to do, and what it must not. */
async function checkLogin(name: LoginName, connectionString: string): Promise<void> {
  const client = createDatabaseClient({ connectionString });
  const mayNot = {
    api: [sql`select from public.job_attempts limit 1`, sql`set role iuno_worker`],
    worker: [sql`select password from public.auth_accounts limit 1`, sql`set role iuno_api`],
  }[name];
  try {
    const [me] = await client.db.execute<{ name: string; isLimited: boolean }>(sql`select rolname as name, not (rolsuper or rolbypassrls) as "isLimited" from pg_roles where rolname = current_user`);
    if (me?.name !== ROLES[name] || !me.isLimited) throw new Error(`The login of ${ROLES[name]} has other rights than it should have`);
    await client.db.execute(sql`select from public.users limit 1`);
    for (const query of mayNot) {
      const code = await client.db.execute(query).then(() => "nothing", codeOf);
      if (code !== "42501") throw new Error(`${ROLES[name]} may do more than it should (${code})`);
    }
  } finally {
    await client.close();
  }
}

/**
 * Lets the API and the jobs sign in as their own roles, each with a new random
 * password, and returns their addresses once these are known to work. A login
 * that does not work is taken away again. A login that is in use stops working.
 */
export async function createLogins(owner: IunoDatabase, databaseUrl: string): Promise<Record<LoginName, string>> {
  const addresses = { api: "", worker: "" };
  try {
    for (const name of ["api", "worker"] as const) {
      const password = randomBytes(32).toString("base64url");
      addresses[name] = addressFor(databaseUrl, ROLES[name], password);
      await owner.execute(sql.raw(`alter role ${ROLES[name]} with login password '${scramVerifier(password)}'`));
    }
    for (const name of ["api", "worker"] as const) await checkLogin(name, addresses[name]);
    return addresses;
  } catch (error) {
    for (const role of Object.values(ROLES)) await owner.execute(sql.raw(`alter role ${role} with nologin password null`)).catch(() => undefined);
    throw error;
  }
}

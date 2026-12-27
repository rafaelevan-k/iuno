import { sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";

/**
 * Every table with rows about a user, going by the database itself: it refers to
 * a user or an account, or to another table that does.
 */
export async function listTablesOfUsers(db: IunoDatabase): Promise<string[]> {
  const result = await db.execute(sql`
    with recursive owned(id) as (
      select unnest(array['public.users'::regclass::oid, 'public.auth_users'::regclass::oid])
      union
      select attrelid from pg_attribute join pg_class on pg_class.oid = attrelid
        where attname = 'user_id' and relkind = 'r' and relnamespace = 'public'::regnamespace
      union
      select conrelid from pg_constraint join owned on confrelid = owned.id where contype = 'f'
    )
    select relname as name from pg_class join owned on owned.id = pg_class.oid order by relname
  `) as unknown as { rows: { name: string }[] };
  return result.rows.map(({ name }) => name);
}

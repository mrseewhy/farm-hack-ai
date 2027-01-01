import { sql } from "drizzle-orm";
import { logDeletion } from "./deletion-log";
import type { db } from "./dal/db";

/**
 * Remove an account and everything it holds, in the caller's transaction, with
 * the account row already locked. Photo files are listed by the database trigger
 * and deleted from storage afterwards (lib/data/photo-deletion.ts).
 */
export async function removeAccount(tx: Pick<typeof db, "execute">, id: string) {
  // The lock a question takes. One being saved finishes first and goes too. Later ones find no account.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  await tx.execute(sql`DELETE FROM conversations WHERE user_id=${id}`);
  await tx.execute(sql`DELETE FROM assessment_usage WHERE user_id=${id}`);
  await tx.execute(sql`DELETE FROM user_consents WHERE user_id=${id}`);
  await tx.execute(sql`DELETE FROM "user" WHERE id=${id}`);
  await logDeletion(tx, "account", id);
}

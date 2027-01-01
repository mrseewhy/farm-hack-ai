import { sql } from "drizzle-orm";
import type { db } from "./dal/db";

/** Longer than any backup may be kept (docs/data-recovery.md). */
export const DELETION_LOG_DAYS = 35;

/**
 * Note a deletion someone asked for, in the same transaction. A restored backup
 * brings the data back, and this is how it is deleted again. Old chats are not
 * noted, because the daily cleanup finds them by date.
 */
export function logDeletion(tx: Pick<typeof db, "execute">, kind: "chat" | "account" | "enquiry", target: string) {
  return tx.execute(sql`insert into deletion_log (kind, target) values (${kind}, ${target})
    on conflict (kind, target) do update set deleted_at = now()`);
}

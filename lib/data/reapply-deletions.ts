import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { removeAccount } from "./delete-account";
import { logDeletion } from "./deletion-log";

/**
 * After a backup is restored, repeat what people asked for since it was made.
 *
 * `last` is the database that was in use, read only. `restored` is the copy
 * that will replace it, already migrated. Everything happens in one transaction
 * on the restored copy, and is rolled back unless `apply` is set. Running it
 * twice changes nothing more.
 */
export async function reapplyDeletions(last: Pool, restored: Pool, { apply = false } = {}) {
  // As JSON made by the database, so no time zone is applied on the way.
  const read = async <T,>(query: string) => (await last.query(`select to_jsonb(q) as row from (${query}) q`)).rows.map(({ row }) => row as T);
  const [log, accounts, passwords, consents, contacts, reviews, photos, filesInUse, chats] = await Promise.all([
    read<{ kind: "chat" | "account" | "enquiry"; target: string }>(`select kind, target from deletion_log`),
    read(`select id, role, banned from "user"`),
    read(`select id, password, "updatedAt" from account where password is not null`),
    read(`select id, user_id, revoked_at from user_consents where revoked_at is not null`),
    read(`select assessment_id, ended_at from contact_permissions where ended_at is not null`),
    read(`select * from safety_reviews`),
    read<{ id: string }>(`select public_id as id from photo_deletions`),
    read<{ id: string }>(`select cloudinary_public_id as id from message_images`),
    read<{ id: number }>(`select id from conversations`),
  ]);
  const result = { chats: 0, accounts: 0, enquiries: 0, accountsUpdated: 0, passwords: 0, consents: 0, contactNumbers: 0, decisions: 0, photosListed: 0, signedOut: 0, chatsToCheck: [] as number[] };
  const db = drizzle(restored);
  const undo = new Error("dry run");
  try {
    await db.transaction(async (tx) => {
      const run = async (query: ReturnType<typeof sql>) => (await tx.execute(query)).rowCount ?? 0;
      const json = (rows: unknown[]) => sql`${JSON.stringify(rows)}::jsonb`;
      for (const { kind, target } of log) {
        if (kind === "account") {
          const { rows } = await tx.execute(sql`select 1 from "user" where id = ${target} for update`);
          if (!rows.length) continue;
          await removeAccount(tx, target);
          result.accounts += 1;
        } else if (kind === "chat") result.chats += await run(sql`delete from conversations where id = ${Number(target)}`);
        else result.enquiries += await run(sql`delete from enquiries where id = ${Number(target)}`);
      }
      for (const { kind, target } of log) await logDeletion(tx, kind, target);

      // Access that was removed, and passwords changed since.
      result.accountsUpdated = await run(sql`update "user" u set role = v.role, banned = v.banned
        from jsonb_to_recordset(${json(accounts)}) as v(id text, role text, banned boolean)
        where u.id = v.id and (u.role, u.banned) is distinct from (v.role, v.banned)`);
      result.passwords = await run(sql`update account a set password = v.password, "updatedAt" = v."updatedAt"
        from jsonb_to_recordset(${json(passwords)}) as v(id text, password text, "updatedAt" timestamptz)
        where a.id = v.id and a.password is distinct from v.password`);
      // Old sign-ins and links must not work again.
      result.signedOut = await run(sql`delete from "session"`);
      await run(sql`delete from verification`);
      await run(sql`delete from account_invitations`);

      result.consents = await run(sql`update user_consents c set revoked_at = v.revoked_at
        from jsonb_to_recordset(${json(consents)}) as v(id int, user_id text, revoked_at timestamp)
        where c.id = v.id and c.user_id = v.user_id and c.revoked_at is null`);
      result.contactNumbers = await run(sql`update contact_permissions p set contact = null, ended_at = v.ended_at
        from jsonb_to_recordset(${json(contacts)}) as v(assessment_id int, ended_at timestamp)
        where p.assessment_id = v.assessment_id and p.ended_at is null`);
      // Without these, advice that was withdrawn would be shown again.
      result.decisions = await run(sql`insert into safety_reviews
        select r.* from jsonb_populate_recordset(null::safety_reviews, ${json(reviews)}) r
        where exists (select 1 from assessments a where a.id = r.assessment_id) on conflict do nothing`);
      await tx.execute(sql`select setval(pg_get_serial_sequence('safety_reviews', 'id'), greatest((select max(id) from safety_reviews), 1))`);

      // Files waiting to be deleted, and files added since, whose chats the backup does not have.
      const files = [...photos.map(({ id }) => ({ id, days: 0 })), ...filesInUse.map(({ id }) => ({ id, days: 7 }))];
      result.photosListed = await run(sql`insert into photo_deletions (public_id, next_try_at)
        select v.id, now() + v.days * interval '1 day' from jsonb_to_recordset(${json(files)}) as v(id text, days int)
        where not exists (select 1 from message_images i where i.cloudinary_public_id = v.id) on conflict do nothing`);

      // In the backup, gone from the last database, and nobody asked: old chats, or the damage itself.
      const kept = new Set(chats.map(({ id }) => id));
      const { rows } = await tx.execute<{ id: number }>(sql`select id from conversations order by id`);
      result.chatsToCheck = rows.map(({ id }) => id).filter((id) => !kept.has(id));
      if (!apply) throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
  }
  return result;
}
